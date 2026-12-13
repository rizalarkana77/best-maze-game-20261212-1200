// Entrypoint build untuk entry "Lantern of the Sunken Vault".
//
// Tugas file ini sederhana: menyiapkan folder output yang bersih, menyalin
// aset game beserta screenshot ke dalamnya, lalu meminta vendor make.fun
// menyusun dossier JSON yang menggambarkan isi output tersebut.
// Dijalankan langsung dengan Node 22 (`node main.ts`), tanpa dependensi
// di luar standard library dan modul vendor yang sudah disertakan repo.

import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildDossier } from './vendor/makefun-game.ts';

// Lokasi repo ditentukan dari posisi file ini, bukan dari cwd pemanggil,
// supaya build tetap benar dari direktori mana pun ia dijalankan.
const repoDir = dirname(fileURLToPath(import.meta.url));

// Tujuan output bisa diarahkan lewat environment; default-nya /output
// sesuai konvensi runner make.fun.
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Pastikan folder output ada, lalu kosongkan isinya agar tidak ada sisa
// file dari build sebelumnya yang ikut terkirim.
mkdirSync(outputDir, { recursive: true });
for (const entry of readdirSync(outputDir)) {
  rmSync(join(outputDir, entry), { recursive: true, force: true });
}

// Salin dua folder yang menjadi isi entry: game statis dan screenshot-nya.
cpSync(join(repoDir, 'game'), join(outputDir, 'game'), { recursive: true });
cpSync(join(repoDir, 'screenshots'), join(outputDir, 'screenshots'), {
  recursive: true,
});

// buildDossier memvalidasi batas ukuran/jumlah file dan mengembalikan
// byte JSON yang sudah siap tulis, jadi hasilnya ditulis apa adanya.
const dossier = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(outputDir, 'dossier.json'), dossier);

console.log(`Lantern of the Sunken Vault: build selesai ke ${outputDir}`);
