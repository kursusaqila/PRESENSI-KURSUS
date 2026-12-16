import assert from 'node:assert/strict';
import test from 'node:test';
import type { Session } from '../types/index.ts';
import { parseCsvTextToRows, parseStudentImportRows } from './studentImport.ts';

const SAMPLE_SESSIONS: Session[] = [
  {
    idSesi: 'SESI-1',
    namaSesi: 'Sesi 1',
    jamMulai: '08:00',
    jamSelesai: '10:00',
    status: 'Aktif',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    idSesi: 'SESI-2',
    namaSesi: 'Sesi 2',
    jamMulai: '10:00',
    jamSelesai: '12:00',
    status: 'Aktif',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

test('parses Excel rows with Indonesian headers, flexible session names, and numeric phone normalization', () => {
  const rows = [
    ['No', 'NIS', 'Nama Lengkap', 'Sesi', 'Kuota', 'Nomor HP', 'Status'],
    [1, '2026.01.021', 'Budi Santoso', 'Sesi 1', 70, 81251009911, 'Aktif'],
    [2, '2026.02.022', 'Citra Dewi', 'SESI-2', 50, '081344556677', 'Tidak Aktif'],
    [3, 'BAD-NIS', 'Salah NIS', 'Sesi 1', 70, '', 'Aktif'],
    [4, '2026.01.021', 'Duplikat Budi', 'Sesi 1', 70, '', 'Aktif'],
    [5, '2026.01.023', 'Sesi Salah', 'SESI-99', 70, '', 'Aktif'],
  ];

  const result = parseStudentImportRows(rows, SAMPLE_SESSIONS);
  assert.equal(result.validRows.length, 2);
  assert.equal(result.invalidRows.length, 3);

  assert.equal(result.validRows[0]?.nis, '2026.01.021');
  assert.equal(result.validRows[0]?.sesiId, 'SESI-1');
  assert.equal(result.validRows[0]?.nomorHp, '081251009911');
  assert.equal(result.validRows[1]?.sesiId, 'SESI-2');
  assert.equal(result.validRows[1]?.status, 'Tidak Aktif');
});

test('parses semicolon-delimited Indonesian CSV exports cleanly', () => {
  const csv = [
    'NIS;Nama Lengkap;Sesi;Nomor HP',
    '2026.01.030;Ahmad Zaki;1;085211223344',
    '2026.02.031;Rina Melati;Sesi 2;081299887766',
  ].join('\n');

  const rows = parseCsvTextToRows(csv);
  const result = parseStudentImportRows(rows, SAMPLE_SESSIONS);
  assert.equal(result.validRows.length, 2);
  assert.equal(result.invalidRows.length, 0);
  assert.equal(result.validRows[0]?.sesiId, 'SESI-1');
  assert.equal(result.validRows[1]?.sesiId, 'SESI-2');
});
