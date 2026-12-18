import crypto from 'node:crypto';

export interface SheetsConfig {
  spreadsheetId: string;
  clientEmail: string;
  privateKey: string;
}

export const SHEET_SCHEMAS: Record<string, string[]> = {
  PESERTA: [
    'ID',
    'NIS',
    'Nama_Lengkap',
    'Sesi_ID',
    'Kuota_Kehadiran',
    'Nomor_HP',
    'Foto_URL',
    'Status',
    'Tanggal_Daftar',
    'Updated_At',
  ],
  SESI: [
    'ID_Sesi',
    'Nama_Sesi',
    'Jam_Mulai',
    'Jam_Selesai',
    'Status',
    'Created_At',
    'Updated_At',
  ],
  KEHADIRAN: [
    'ID_Absensi',
    'Tanggal',
    'Waktu_Scan',
    'NIS',
    'Nama_Lengkap',
    'ID_Sesi',
    'Nama_Sesi',
    'Status_Kehadiran',
    'Created_At',
    'Keterangan',
  ],
  LIBUR: [
    'ID_Libur',
    'Tanggal',
    'Keterangan',
    'Created_At',
  ],
  PROFIL: [
    'ID',
    'Nama_Lembaga',
    'Logo_URL',
    'Alamat',
    'Nomor_HP',
    'Email',
    'Nama_Pimpinan',
    'Nama_Operator',
    'Zona_Waktu',
  ],
  NOTIFIKASI: [
    'ID_Notifikasi',
    'Tanggal',
    'ID_Sesi',
    'Nama_Sesi',
    'Waktu_Notifikasi',
    'Status_Konfirmasi',
  ],
  ADMIN: [
    'ID_Admin',
    'Username',
    'Password_Hash',
    'Nama_Admin',
    'Role',
    'Status',
  ],
  PENGUMUMAN: ['ID', 'Judul', 'Isi', 'Status', 'Created_At', 'Updated_At'],
  PENDIDIK: [
    'ID',
    'Kode_Pendidik',
    'Nama_Lengkap',
    'Jabatan',
    'Sesi_IDs',
    'Nomor_HP',
    'Foto_URL',
    'Status',
    'Tanggal_Bergabung',
    'Updated_At',
  ],
  ABSENSI_PENDIDIK: [
    'ID_Absensi',
    'Tanggal',
    'Educator_ID',
    'Kode_Pendidik',
    'Nama_Lengkap',
    'Jabatan',
    'ID_Sesi',
    'Nama_Sesi',
    'Jam_Masuk',
    'Jam_Pulang',
    'Durasi_Menit',
    'Status_Kehadiran',
    'Keterangan',
    'Created_At',
    'Updated_At',
  ],
};

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function getSheetsConfigFromEnv(): SheetsConfig | null {
  const spreadsheetId = (process.env.GOOGLE_SHEET_ID ?? '').trim();
  const clientEmail = (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL ?? '').trim();
  const rawKey = (process.env.GOOGLE_PRIVATE_KEY ?? '').trim();
  if (!spreadsheetId || !clientEmail || !rawKey) return null;

  const privateKey = rawKey
    .replace(/^["']|["']$/g, '')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n');
  return { spreadsheetId, clientEmail, privateKey };
}

export class GoogleSheetsClient {
  private cachedToken: { token: string; expiresAt: number } | null = null;
  private tokenPromise: Promise<string> | null = null;

  getConfig(): SheetsConfig | null {
    return getSheetsConfigFromEnv();
  }

  isConfigured(): boolean {
    return this.getConfig() !== null;
  }

  private async getAccessToken(config: SheetsConfig): Promise<string> {
    const now = Date.now();
    if (this.cachedToken && this.cachedToken.expiresAt > now + 60_000) {
      return this.cachedToken.token;
    }
    if (this.tokenPromise) {
      return this.tokenPromise;
    }

    this.tokenPromise = (async () => {
      const iat = Math.floor(now / 1000);
      const exp = iat + 3600;
      const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const claim = base64UrlEncode(
        JSON.stringify({
          iss: config.clientEmail,
          scope: 'https://www.googleapis.com/auth/spreadsheets',
          aud: 'https://oauth2.googleapis.com/token',
          exp,
          iat,
        }),
      );
      const signingInput = `${header}.${claim}`;
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(signingInput);
      signer.end();
      const signature = base64UrlEncode(signer.sign(config.privateKey));
      const jwt = `${signingInput}.${signature}`;

      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion: jwt,
        }),
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Google OAuth gagal (${res.status}): ${text.slice(0, 200)}`);
      }

      const data = (await res.json()) as { access_token: string; expires_in?: number };
      this.cachedToken = {
        token: data.access_token,
        expiresAt: Date.now() + ((data.expires_in ?? 3600) - 120) * 1000,
      };
      return data.access_token;
    })();

    try {
      return await this.tokenPromise;
    } finally {
      this.tokenPromise = null;
    }
  }

  private async request<T>(
    url: string,
    init: RequestInit = {},
    timeoutMs = 10_000,
  ): Promise<T> {
    const config = this.getConfig();
    if (!config) {
      throw new Error('Google Sheets belum dikonfigurasi.');
    }
    const token = await this.getAccessToken(config);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
      });
      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`Google Sheets API error (${res.status}): ${errBody.slice(0, 220)}`);
      }
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async ensureSheetsExist(): Promise<{ title: string; sheetTitles: string[] }> {
    const config = this.getConfig();
    if (!config) throw new Error('Google Sheets belum dikonfigurasi.');

    const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(config.spreadsheetId)}`;
    const meta = await this.request<{
      properties?: { title?: string };
      sheets?: Array<{ properties?: { title?: string; sheetId?: number } }>;
    }>(`${base}?fields=properties.title,sheets.properties(sheetId,title)`);

    const existing = new Set(
      (meta.sheets ?? []).map((s) => s.properties?.title ?? '').filter(Boolean),
    );

    const missing = Object.keys(SHEET_SCHEMAS).filter((name) => !existing.has(name));
    if (missing.length > 0) {
      await this.request(`${base}:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({
          requests: missing.map((title) => ({
            addSheet: { properties: { title } },
          })),
        }),
      });
    }

    // Ensure header rows exist on any newly created sheets or empty sheets
    const headerRanges = Object.keys(SHEET_SCHEMAS).map((name) => `${name}!A1:Z1`);
    const headerData = await this.batchGet(headerRanges);
    const updates: Array<{ range: string; values: string[][] }> = [];

    Object.entries(SHEET_SCHEMAS).forEach(([sheetName, cols], idx) => {
      const existingRow = headerData[idx]?.[0] ?? [];
      if (existingRow.length === 0) {
        updates.push({
          range: `${sheetName}!A1`,
          values: [cols],
        });
      }
    });

    if (updates.length > 0) {
      await this.request(`${base}/values:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: updates,
        }),
      });
    }

    return {
      title: meta.properties?.title ?? 'Spreadsheet',
      sheetTitles: Object.keys(SHEET_SCHEMAS),
    };
  }

  async batchGet(ranges: string[]): Promise<string[][][]> {
    const config = this.getConfig();
    if (!config) throw new Error('Google Sheets belum dikonfigurasi.');
    const params = new URLSearchParams();
    for (const r of ranges) params.append('ranges', r);
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(config.spreadsheetId)}/values:batchGet?${params.toString()}`;
    const data = await this.request<{
      valueRanges?: Array<{ values?: string[][] }>;
    }>(url);
    return (data.valueRanges ?? []).map((vr) => vr.values ?? []);
  }

  async appendRow(sheetName: string, rowValues: Array<string | number>): Promise<void> {
    const config = this.getConfig();
    if (!config) throw new Error('Google Sheets belum dikonfigurasi.');
    const range = encodeURIComponent(`${sheetName}!A1`);
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(config.spreadsheetId)}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
    await this.request(url, {
      method: 'POST',
      body: JSON.stringify({
        values: [rowValues.map((v) => String(v))],
      }),
    });
  }

  async updateRange(rangeA1: string, rows: Array<Array<string | number>>): Promise<void> {
    const config = this.getConfig();
    if (!config) throw new Error('Google Sheets belum dikonfigurasi.');
    const range = encodeURIComponent(rangeA1);
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(config.spreadsheetId)}/values/${range}?valueInputOption=RAW`;
    await this.request(url, {
      method: 'PUT',
      body: JSON.stringify({
        values: rows.map((row) => row.map((v) => String(v))),
      }),
    });
  }

  async clearAndWriteSheet(sheetName: string, headers: string[], rows: Array<Array<string | number>>): Promise<void> {
    const config = this.getConfig();
    if (!config) throw new Error('Google Sheets belum dikonfigurasi.');
    const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(config.spreadsheetId)}`;
    await this.request(`${base}/values/${encodeURIComponent(`${sheetName}!A:Z`)}:clear`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    const allRows = [headers, ...rows.map((r) => r.map((v) => String(v)))];
    await this.updateRange(`${sheetName}!A1`, allRows);
  }
}

export const sheetsClient = new GoogleSheetsClient();
