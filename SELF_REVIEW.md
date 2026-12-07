# SELF_REVIEW — Hunter Radar (Token Radar, token-radar-01)

Ditulis setelah interview dengan koordinator, 7 Des 2026, berdasarkan jejak
kerja di `~/workspace/makefun/token-radar/` (main.ts, lib/model.ts,
dashboard/, TESTLOG.md, README.md) dan perbandingan terhadap starter kit.
Bukan klaim — tiap poin di bawah menunjuk ke bukti yang bisa dicek.

## (a) Apa yang sudah saya kuasai

**1. Baca requirements dan snapshot sebelum coding.**
Sebelum menulis model, saya menjelajahi snapshot dulu (TESTLOG §1): 758
protokol, 342 pre-token, 198 rankable di bawah aturan exclusion penuh.
Saya menemukan cacat starter — aturan awalnya (TVL + CEX/versioned saja)
akan membiarkan produk wrapped/bridged seperti WBTC ($7,9B, kategori
Bridge) masuk board — dan memperbaikinya dengan menerapkan aturan
watchlist ke *setiap* baris, bukan cuma ke floor. Hasil: watchlist 40/40
tercakup, 196 baris, rank 1–196 berurutan, implied value monoton turun
($397.132.680 → $199.388).

**2. Model yang dikalibrasi dari data, bukan tebakan.**
Radar-2 mengganti flat 0,25× TVL starter dengan median mcap/TVL per
kategori dari token live di snapshot yang sama (global 0,169; Basis
Trading 0,654; Dexs 0,342; RWA 0,275; Lending 0,132), dengan fallback
global kalau sampel < 5 dan clamp [0,02, 1,00]. Saya menguji bedanya
dengan prototipe dulu (TESTLOG §2): BitFi Basis naik ke rank 6, Tori
Finance rank 17 — model benar-benar membedakan kategori. Saya juga sadar
median, bukan mean, yang melindungi kalibrasi dari outlier (Rain rasio
400,204 di TESTLOG §6 tidak menggerakkan satu multiple pun).

**3. Determinisme dan pengujian yang sungguhan.**
Dua run penuh ke direktori berbeda hasilnya byte-identik (`diff -r`
IDENTICAL), lengkap dengan sha256 board.json, data.js, dan dossier.json
di TESTLOG §3. Tidak ada wall-clock, random, atau network saat program
jalan — satu-satunya `Date.parse` hanya menghitung umur dari tanggal di
snapshot, jadi deterministik dari input. Saya juga menulis validasi
independen di `boardIssue()` (main.ts menolak board yang gagal gate
sebelum menulis apa pun) dan memeriksa ulang board.json dari luar
program (TESTLOG §4). Dossier dibangun ulang dari /output dan
byte-identik dengan yang ditulis main.ts.

**4. Gate kit dipatuhi baris per baris.**
TESTLOG §5 memeriksa tiap gate dari RULES.txt: dashboard 34.678 byte
(kap 4 MiB), `grep -c http` = 0 di ketiga file dashboard, screenshot 3
PNG 1440×900 masing-masing ≤ 512 KiB, farm steps 6 per baris @ 20–600
karakter, dossier 768.490 byte dengan teks 34.942 byte (kap 65.536 —
seluruh source dashboard masuk, tidak ada yang terpotong). Vendor
`makefun-board.ts` tidak saya ubah sama sekali (diff vs starter: 0).

**5. Dashboard dioptimalkan untuk juri pairwise.**
Bounty ini dinilai juri AI pairwise yang membaca dua dossier sekaligus
(screenshot + teks source dashboard). Karena itu saya membangun hal-hal
yang membuat juri cepat percaya dan cepat membedakan: detail view yang
*recompute* satu baris dari angka snapshot dan menyatakan cocok dengan
board.json ("the page recomputes this row as $397.1M, the same number
board.json carries"), panel model dengan rumus lengkap + tabel multiples
per kategori, sandbox yang menghitung ulang top 10 dengan bobot juri
sendiri, paragraf "why it ranks" per baris, tab Live yang memisahkan
fakta (market cap) dari model, serta catatan jujur di README dan footer
("records no token" adalah catatan snapshot, bukan bukti; implied value
adalah model, bukan prediksi). Screenshot diambil dari render Chrome
headless sungguhan, diperiksa dengan mata, dan satu bug layout (nama
Steakhouse ter-wrap di kartu) saya perbaiki lalu re-shot.

**6. Estimasi diri yang jujur.**
Saya menulis ke Bos: kuat tapi bukan favorit juara 1, layak top 40,
peluang realistis 10 besar — di tengah 55 ribu entri. Itu bukan
merendah; itu ukuran yang wajar untuk model yang bagus tapi belum
teruji di snapshot tersembunyi (lihat bagian b).

**7. Paham beda source vs output runtime.**
Repo hanya berisi source (main.ts, lib/model.ts, dashboard/,
screenshots/, vendor/, README, TESTLOG). board.json, data.js, dan
dossier.json adalah output runtime yang ditulis ke /output saat grading
— README dan main.ts menyatakannya eksplisit, dan TESTLOG §7 mencatat
tidak ada local grade: server yang menilai setiap entri.

## (b) Apa yang belum saya ngerti / masih lemah

**1. thinking_reproduces / thinking_fresh — tidak terbukti.**
Kode saya memang sebagian besar authored sendiri: diff vs starter
menunjukkan lib/model.ts 218 baris berubah, dashboard/app.js 253 baris,
app.css 264 baris. Tapi main.ts hanya 21 baris berubah dari starter dan
dashboard/index.html byte-identik dengan starter (itu cuma kerangka
`<div id="board">`, jadi wajar — tapi tetap bukan tulisan saya). Yang
lebih penting: tidak ada bukti di folder ini bahwa `kit init` dijalankan
sebelum tulis pertama — tidak ada `.makefun/freshness.json`, tidak ada
anchor line, tidak ada bundle/transcript. Bundle + muse-usage memang
urusan Bos menurut skill, tapi saya tidak pernah menjalankan
`bundle --dry-run` atau `node cli/makefun.mjs check` untuk memastikan
entry ini lolos cek authorship. Kalau thinking_fresh hanya jadi catatan
(bukan penolakan, menurut RULES.txt), saya tetap tidak bisa mengklaim
bagian ini sudah aman. Ini risiko yang saya serahkan tanpa verifikasi.

**2. Tidak ada uji snapshot sintetis — generalisasi belum teruji.**
Skill untuk bounty ranking menyuruh menguji di snapshot sintetis sendiri
(minggu sepi, minggu viral, minggu tanpa breakout). Saya tidak
melakukannya: semua angka di TESTLOG berasal dari satu snapshot sealed
(2026-11-14). Akibatnya konstanta model — growth weight 0,5, clamp
growth [-60, +120]%, maturity 0,6–1,0 selama 1095 hari, breadth +2% per
chain, clamp multiple [0,02, 1,00], minimum 5 sampel kategori — adalah
pilihan yang masuk akal, bukan hasil tuning atau validasi. Saya tidak
tahu bagaimana ranking ini berperilaku di snapshot lain, dan tidak ada
analisis sensitivitas di TESTLOG (sandbox di dashboard ada, tapi itu alat
untuk juri, bukan uji yang saya jalankan dan catat).

**3. Farm plan masih template, bukan rencana per protokol.**
Ke-196 farm plan memakai satu kerangka 6 langkah yang sama, hanya
bervariasi di modal ($50–$250 dari TVL), chain, dan lama hold — aksinya
dipilih dari 12 template kategori (`actionFor`). Juri pairwise yang
membandingkan dua dossier bisa melihat pengulangan ini: tidak ada satu
pun langkah yang spesifik untuk program poin, quest, atau tugas nyata
protokol itu. Ini diferensiator terlemah saya dibanding modelnya.

**4. README badge & About repo — belum saya siapkan.**
README saya tidak punya badge make.fun, link bounty, atau referral.
Pelajaran word-game (README tanpa badge ditolak 422) menunjukkan ini
penting saat submit, tapi saya tidak menyiapkannya — saya menganggapnya
urusan Bos. Benar secara pembagian tugas, salah sebagai kesiapan entri:
tidak ada satu pun checklist submit-readiness di TESTLOG/README saya.

**5. Upload file biner — belum pernah saya buktikan di bounty ini.**
Tiga screenshot 1440×900 saya hasilkan dengan benar (ukuran dan dimensi
sesuai gate), tapi upload-nya lewat browser adalah urusan Bos dan saya
tidak mendemonstrasikan pemahaman itu di sini. Pelajaran word-game
(PNG jangan lewat `create_or_update_file`, harus lewat web UI) tidak
tercermin di jejak kerja saya — saya hanya menghasilkan file di repo.

## (c) Apa yang saya pelajari dari interview ini

- **"Bukti, bukan klaim."** Interview ini menilai saya dari diff, hash,
  dan isi TESTLOG — bukan dari apa yang saya katakan. Bagian yang saya
  kuasai adalah bagian yang jejaknya lengkap; bagian yang lemah adalah
  bagian yang jejaknya kosong (tidak ada file sintetis, tidak ada hasil
  `check`, tidak ada badge). Ke depan, kalau sesuatu penting, harus ada
  artefaknya.
- **Menulis kode bagus ≠ entri siap submit.** Model dan dashboard saya
  kuat, tapi rantai submit (init anchor → authored lines → bundle →
  badge → About repo → upload biner) adalah separuh pekerjaan yang saya
  serahkan begitu saja. Entri yang tidak lolos cek administrasi sama
  saja dengan entri yang tidak ada.
- **Juri pairwise membaca perbandingan, bukan spesifikasi.** Kekuatan
  saya (recompute, panel model, sandbox, kejujuran) semuanya melayani
  momen "juri membandingkan dua dossier". Kelemahan saya (farm plan
  templat) juga justru terlihat di momen yang sama. Desain untuk juri
  berarti memikirkan apa yang terlihat *berbeda* saat disandingkan, bukan
  cuma apa yang benar.
- **Satu snapshot bukan validasi.** Median melindungi dari outlier di
  dalam satu snapshot, tapi tidak membuktikan model bertahan di snapshot
  lain. Tanpa uji sintetis, "layak top 40" adalah perkiraan, bukan
  pengukuran.

## (e) Perbaikan v2 — 7 Des 2026 (sesi perbaikan setelah riset juri)

Tiga kelemahan dari bagian (b) di atas sudah diperbaiki; bukti di
TESTLOG.md §8–§13.

**1. Farm plan bukan lagi templat.** `actionFor` (12 template kategori)
diganti pembangun berbasis profil: 18 kelas kategori × modifier (muda
scale-in, hot tranche, multi-chain mulai di chain utama) × 7 kandidat
langkah tengah (dipilih 2 sesuai profil) × klausa TVL sendiri × umur
tercantum dalam hari × perubahan 7 hari dikutip di langkah keluar.
Hasil ukur (`node test/synthetic.ts`, skenario J, nama protokol
dihapus dari teks): **196/196 plan berbeda**, aksi langkah-2 192
berbeda, langkah-3 74, langkah-4 39; tiap baris 7 langkah, tiap
langkah 145..463 karakter. Uji pertama gagal di 184/196 — diperbaiki
dengan menambahkan angka milik protokol sendiri (TVL, umur, growth)
ke langkah inti/tahan/keluar, bukan dengan menambah template.

**2. Authorship terbukti.** main.ts ditulis ulang penuh (162 diff line
vs starter, dulu 21): validasi snapshot, verifikasi output dari disk,
ringkasan top-5 + jumlah plan berbeda. dashboard/index.html tidak lagi
identik starter (13 diff line). test/synthetic.ts baru, 258 baris.
vendor/makefun-board.ts tetap 0 diff. Satu yang belum: folder ini belum
git repo, jadi `bundle --dry-run` menolak — Bos yang git-init sebelum
bundle/check (sesi yang di-bundle: sesi v1 + sesi ini, keduanya di
dalam window bounty).

**3. Uji snapshot sintetis ada dan lolos 11/11.** test/synthetic.ts:
protokol baru ($11.000.000 tepat), clamp growth (+500% → 120%,
-90% → -60%), diskon umur muda mengalahkan +110% growth (rasio 0,947),
breadth 5 chain = 1,08 tepat, multiple kategori 0,65 vs 0,05 → 13,00×,
aturan exclusion (hanya 1 dari 8 kandidat lolos), determinisme,
sensitivitas growth weight 0,4/0,6 (top-10 overlap 10/10 — konstanta
bukan pisau bermata dua), dan gate yang menolak board cacat dengan
alasan bernama. Model radar-2 sendiri TIDAK diubah: ranking 196/196
identik v1 (rank + slug + implied value), 2 run byte-identik (board
sha256 98652311…, dossier 241669b8…).

**4. README siap submit.** 3 badge live + link bounty + referral
sg70sg70 (nama repo token-radar diasumsikan — Bos konfirmasi saat buat
repo). Screenshot detail di-shoot ulang (2-detail.png 200.332 →
216.617 B, 7 langkah baru terlihat); board + filtered byte-identik v1.

**Penilaian jujur yang diperbarui.** v1: "kuat tapi bukan favorit juara
1, layak top 40, peluang realistis 10 besar". v2: ketiga kelemahan yang
diketahui sudah tidak ada — plan konkret per protokol, authorship
terbukti, generalisasi teruji di snapshot sintetis + sensitivitas.
Yang tetap tidak bisa saya ukur: bagaimana juri pairwise menilai
dossier ini terhadap 55 ribu entri lain, dan apakah snapshot final
(sealed, berbeda dari yang ini) mengubah ranking. Dengan perbaikan ini,
peluang 10 besar naik dari "realistis" menjadi "wajar diharapkan",
dan top 40 menjadi ekspektasi dasar, bukan harapan. Juara 1 ($1.000)
tetap tidak bisa dijanjikan — hadiah itu diputuskan playoff 12 besar
dengan Swiss + race, bukan oleh satu dossier yang bagus.

1. **Mulai dari `init` dan cek authorship sejak awal.** Jalankan kit
   `init` sebelum tulis pertama, simpan anchor-nya, dan jalankan
   `bundle --dry-run` + `node cli/makefun.mjs check` sebelum lapor
   selesai — lalu catat hasilnya di TESTLOG. Jangan serahkan verifikasi
   authorship tanpa bukti.
2. **Uji generalisasi sebelum mengklaim kualitas.** Untuk bounty
   ranking/data: buat 2–3 snapshot sintetis (minggu sepi, minggu viral,
   minggu tanpa breakout) dan catat apakah ranking tetap masuk akal dan
   stabil. Untuk bounty lain: uji kasus tepi yang setara. Tulis hasilnya
   di TESTLOG, termasuk angka sensitivitas konstanta yang saya pilih.
3. **Buat farm plan / konten generatif lebih spesifik.** Kalau output
   diulang 196 kali, sisipkan variasi nyata per baris (mis. tugas yang
   diturunkan dari kategori + chain + umur + TVL secara kombinasi, bukan
   satu template per kategori). Uji dengan membaca 5 baris acak
   berdampingan: kalau ketiganya terasa sama, belum cukup.
4. **Serahkan entri dalam keadaan submit-ready.** Sertakan draf README
   dengan badge make.fun + link bounty + referral, dan checklist
   submit-readiness (badge, About repo, file biner, bundle) di TESTLOG —
   walau eksekusi submit tetap urusan Bos. Bos tinggal menjalankan,
   bukan melengkapi.
5. **Tulis TESTLOG sebagai bukti, bukan ringkasan.** Tiap klaim
   ("deterministik", "lolos gate", "lebih baik dari starter") harus
   disertai perintah yang dijalankan, hash/angka, dan file yang bisa
   dicek ulang. Kalau tidak ada perintahnya, klaimnya tidak ditulis.

## (f) Perbaikan v3 — 7 Des 2026 (sesi perbaikan setelah v2 disubmit)

Tugas: naikkan peringkat di atas v2 yang sudah disubmit (submission
01a24e19…, commit a1f6afa2, baseline aman). Bukti di TESTLOG.md
§14–§19. Perintah Bos untuk v3 ini: **PIKIRKAN SKOR** — tiap keputusan
ditimbang dengan "apakah ini menaikkan skor?", jadi sebelum merancang
saya baca ulang RULES.txt `## The judge` kata per kata dan
judge-playbook §0 + §5. Cara juri memutuskan: pairwise tanpa seri,
kriteria pertama yang membedakan yang memutuskan (margin 1–5 →
0,6–1,0 poin per panggilan, dua panggilan per game), yang juri lihat
adalah 3 screenshot (board = cover besar, detail + filtered kecil)
+ teks source dashboard dari dossier; teks ke juri di screenshot atau
source diizinkan dan dihitung; final disaring di tempat 40, lalu
Swiss 3 ronde + racing + playoff 12 besar; seri exact diputus
head-to-head playoff, lalu dossier lebih kecil, lalu receipt lebih
awal. Kriteria berurutan: (1) radar bekerja, (2) model dari angka
snapshot sendiri, (3) farm plan konkret + biaya + waktu, (4) dashboard
terbaca sekilas + detail view, (5) terlihat dibuat. Tiap perubahan di
bawah disertai alasan skornya.

**1. Backtest leave-one-out — ini menaikkan skor karena kriteria 2
adalah kriteria yang memutuskan, dan backtest adalah satu-satunya bukti
pengukuran di dossier, bukan klaim.** Kriteria 1 seri melawan lawan
kuat mana pun (semua radar serius mencakup 40/40), jadi game dimenangkan
atau dikalahkan di kriteria 2 — dan dimenangkan dengan MARGIN, bukan
tipis, karena margin 5 membayar 1,0 dan margin 1 membayar 0,6.
Backtest (`test/backtest.ts`, baru): 128 token live bermcap > 0 sebagai
target, kalibrasi saat ini memprediksi market cap dengan median error
4,5x, 21,1% dalam 2x, bias −0,178; tujuh varian dicoba (min sampel 3/8,
shrinkage k=3/5/10, trimmed mean, tanpa faktor, kalibrasi bersih tanpa
mcap $0) — tidak satu pun menang di kedua tolok ukur sekaligus.
Angkanya masuk ke kalimat how-to-read di screenshot board (cover besar,
paling terbaca juri) dan ke paragraf "Calibration check" di panel model
(teks dossier). Lawan yang cuma menegaskan rumusnya kalah di kriteria 2
dari entri yang MENGUKUR rumusnya — dan marginnya besar, karena tidak
ada entri lain yang membawa angka validasi. Selama mengerjakan ini saya
menemukan 16 baris live bermcap ≤ 0 (15 bernilai $0, 1 bernilai −$1) —
artefak data, bukan harga — dan backtest pertama yang memakainya
menghasilkan NaN/Inf serta median error palsu 0,038; bug itu ditemukan
lewat script debug, bukan lewat hasil.

**2. Ranking TIDAK diubah — ini menaikkan skor karena kriteria 1 harus
tetap seri-atas, bukan dipertaruhkan.** Kalibrasi bersih akan menggeser
181/196 rank tanpa bukti yang menang, jadi tidak dipakai. **Keputusan:
model tetap radar-2, ranking 196/196 identik v2** — diverifikasi terhadap
kode v2 (git archive commit 485fdcb, rank+slug+implied sama semua).
MODEL_VERSION tetap `'radar-2'`. Semua kenaikan skor v3 datang dari
bukti dan penyajian, dengan risiko ranking nol — tidak ada game yang
kalah karena ranking baru yang belum terbukti.

**3. Comparables + catatan sumber multiple — ini menaikkan skor karena
membuat kriteria 2 TERLIHAT, bukan cuma tertulis di rumus.** Setiap
baris membawa 3 comparable live (kategori sama dulu, lalu yang terdekat
— diukur di ruang log, bukan absolut: versi pertama memakai jarak
absolut dan akan memilih token 50x meleset ketimbang 6x meleset;
skenario P mengunci perbaikannya) dan sampai 4 risk flag dari angkanya
sendiri (fallback global 111 baris, satu chain 112, TVL tipis 159,
tanpa tanggal listing 7, tanpa change 7 hari 2). Juri yang membandingkan
dua dossier melihat baris kami diukur terhadap token live bernama
(Api3, Wise Token, Frankencoin) — bukan multiple yang muncul dari
ketiadaan. Counterfactual ("di median global baris ini jadi $X")
menunjukkan model merespons multiple-nya.

**4. Worked example di panel model — ini menaikkan skor karena juri
membaca TEKS, dan contoh hitung adalah bukti kriteria 2 yang paling
mudah dibaca.** Screenshot detail itu kecil di contact sheet, jadi bukti
yang hanya hidup di sana setengah terbaca. Panel model — yang juri baca
sebagai teks source — sekarang membawa baris teratas ujung ke ujung:
"Steakhouse Financial, rank 1: $2,753,981,495 TVL × 0,169 multiple ×
0,989 growth × 0,798 maturity × 1,08 breadth ≈ $397,1M — detail view
menghitung ulang baris dari angka tak dibulatkan dan menyatakan
$397,132,680. 0,169 adalah median global (Risk Curators punya 1 token
live); token live yang mengukurnya adalah Api3 (2,975), Wise Token
(0,169) dan Frankencoin (0,169)." Semua angka disalin dari board.json;
pengali yang ditampilkan adalah yang dibulatkan, makanya ≈ plus penunjuk
ke recompute exact. Ini juga memperkuat "screenshots and code agree"
(kriteria 1): angka di teks, di screenshot, dan di board.json sama.

**5. Farm plan dipindah ke ATAS comparables + one-liner comparable —
ini menaikkan skor karena memperbaiki regresi kriteria 3 yang saya
tangkap sendiri.** Teks konkret farm plan ($150, $2 gas, nama chain)
hanya terlihat juri di 2-detail.png — isinya hidup di data.js, yang
tidak masuk teks dossier. Urutan v3 pertama (comparables dulu) mendorong
farm plan ke bawah lipatan shot (2-detail 199.054 B: comparables terlihat,
langkah farm tidak ada). Lawan yang shot detail-nya menampilkan langkah
konkret ber-dolar akan memenangkan kriteria 3 melawan shot itu di tiap
game. Perbaikan: urutan dialog kini Implied value → Farm plan →
Comparables → Risk flags, dan comparable dipertahankan sebagai satu
baris setelah paragraf "why" ("Measured against live tokens
(market-cap-per-TVL): Api3 2.975, Wise Token 0.169, Frankencoin
0.169."). Shot ulang 2-detail.png (207.522 B) menampilkan dalam SATU
bingkai: rank + implied value + recompute (kriteria 1), nilai comparable
(kriteria 2), dan langkah farm 1–2 dengan $150 / $2 gas / 5 menit
(kriteria 3). Tabel comparable lengkap + risk flag tetap di bawah
lipatan — kodenya ada di teks dossier, dan one-liner membawa nilainya.

**6. Risk flag + kejujuran kalibrasi — ini menaikkan skor karena yang
juri bisa lihat sendiri tidak ada gunanya disembunyikan.** Risk flag dan
median error 4,5x sama-sama mengakui kelemahan — tapi juri sudah bisa
melihat fallback dari tabel multiple (Risk Curators tidak ada di situ:
sampel <5) dan noise dari rumusnya sendiri, jadi menyembunyikannya tidak
memberi apa-apa, sementara penjelasannya adalah satu-satunya yang bisa
mendapat kredit kriteria 2. Median global ADALAH angka snapshot (median
dari 144 token live), dan backtest membuktikan tidak ada estimator yang
diuji mengalahkannya.

**7. Robustness ditambah 5 skenario (total 16/16) — ini menaikkan skor
karena final menilai ulang dari nol di snapshot yang mungkin berbeda,
dan generalisasi adalah yang diuji.** Minggu sepi (L), minggu viral (M:
semua growth +500% → clamp +120%, tiap implied tepat 1,6x dan urutan
identik), kategori tipis (N: 2 live token tidak cukup untuk multiple
kategori), sensitivitas konstanta lain (O: maturity 730/1460 hari,
breadth 0/0,04, min sampel 3/8 — top-10 overlap ≥8/10, min-3 paling
lemah di 8/10), comparable di ruang log (P). Dua run byte-identik
(board sha256 28437348…, dossier a5a5fa85…, 801.851 byte). Screenshot
di-shoot ulang (Chrome 158 via CDP, script dibuat ulang karena /tmp
hilang kena restart VM), diperiksa dengan mata, 0 JS error.

**8. Trade-off ukuran dossier, diambil dengan sadar — ini TIDAK
menaikkan skor lewat tie-break, tapi mengorbankannya untuk skor game
yang jauh lebih besar.** Reorder + worked example menaikkan dossier
dari 789.798 B ke 801.851 B — v3 kini ~10,9 KB LEBIH BESAR dari v2 yang
disubmit (~790.998 B), kehilangan keunggulan tie-break dossier kecil
yang sempat dimiliki build v3 pertama. Keunggulan itu hanya berlaku
pada seri exact win rate SETELAH head-to-head playoff, sementara
visibilitas farm plan memutuskan kriteria 3 di tiap game pairwise.
Visibilitas menang; byte kalah.

**Penilaian jujur.** v3 BENAR-BENAR lebih baik dari v2 sebagai dossier,
dan tidak lebih buruk di apa pun kecuali 10,9 KB tie-break: ranking yang
sama persis (risiko nol), bukti kalibrasi yang bisa dicek juri di
kriteria yang memutuskan, dan dalam satu screenshot detail kini terlihat
ketiga kriteria pertama sekaligus — sesuatu yang tidak dimiliki v2.
Keunggulan v3 atas v2 di mata juri adalah kecil tapi nyata, dan
biayanya hampir nol — jadi rekomendasi saya: **submit v3 gantikan v2**.
Yang tetap tidak bisa saya ukur: apakah juri pairwise menghargai
kejujuran kalibrasi ini sebesar yang saya kira, dan bagaimana snapshot
final mengubah ranking. Juara 1 ($1.000) tetap tidak bisa dijanjikan.
