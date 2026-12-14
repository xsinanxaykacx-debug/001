import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../dist/oran.html', import.meta.url), 'utf8');
const matrix = readFileSync(new URL('../dist/js/filters/matrix.js', import.meta.url), 'utf8');
const table = readFileSync(new URL('../dist/js/ui/render-table.js', import.meta.url), 'utf8');
const analysis = readFileSync(new URL('../dist/js/analysis/eslestir.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../dist/css/accessibility.css', import.meta.url), 'utf8');

test('istatistik filtreleri native button ve başlangıçta aria-pressed=false', () => {
  const chips = [...html.matchAll(/<button type="button" class="stat-chip clickable" aria-pressed="false"[\s\S]*?<\/button>/g)];
  assert.equal(chips.length, 0);
  assert.doesNotMatch(html, /<div class="stat-chip clickable"/);
  assert.match(html, /<div id="istatistikler" hidden><\/div>/);
});

test('istatistik filtre seçimi ve sıfırlaması aria-pressed değerini senkron tutuyor', () => {
  assert.match(table, /function statChipDurumunuGuncelle\(aktifChip = null\)/);
  assert.match(table, /chip\.setAttribute\("aria-pressed", String\(aktif\)\)/);
  assert.match(table, /statChipDurumunuGuncelle\(el\)/);
  assert.match(table, /statChipDurumunuGuncelle\(\)/);
  assert.match(analysis, /setAttribute\("aria-pressed", "false"\)/);
});

test('akordeon başlıkları ilişkili paneli ve genişletilmiş durumunu bildiriyor', () => {
  assert.match(matrix, /"aria-expanded": String\(isOpen\)/);
  assert.match(matrix, /"aria-controls": `acc-body-\$\{kat\.key\}`/);
  assert.match(matrix, /className: "acc-body", id: `acc-body-\$\{kat\.key\}`/);
  assert.match(matrix, /setAttribute\("aria-expanded", String\(acik\)\)/);
});

test('tüm etkileşimli öğeler için görünür focus-visible göstergesi var', () => {
  assert.match(css, /:focus-visible/);
  assert.match(css, /outline: 3px solid/);
  assert.match(css, /outline-offset: 3px/);
});

test('oran renkleri renk dışında desenlerle de ayırt ediliyor', () => {
  for (const name of ['mavi', 'yesil', 'turuncu', 'kirmizi']) {
    assert.match(css, new RegExp(`td\\.oran\\.oran-${name}`));
    assert.match(css, /background-image:/);
  }
});

test('yüksek kontrast tercihi için prefers-contrast: more desteği var', () => {
  assert.match(css, /@media \(prefers-contrast: more\)/);
  assert.match(css, /body:not\(\.dark-mode\)/);
  assert.match(css, /body\.dark-mode/);
});

test('erişilebilirlik stilleri ana analiz sayfasına dahil', () => {
  assert.match(html, /href="css\/accessibility\.css"/);
});

test('dashboard özeti ve kullanıcı dostu yan gezinme mevcut', () => {
  assert.match(html, /<nav class="main-nav"/);
});

test('arşiv varsayılan olarak açık ve erişilebilir akordeon olarak kalır', () => {
  assert.match(html, /id="archiveSectionToggle"[^>]*aria-expanded="true"[^>]*aria-controls="archiveSectionContent"/);
  assert.doesNotMatch(html, /id="archiveSectionContent"[^>]*hidden/);
  assert.match(html, /<span>ARŞİV<\/span>/);
  assert.match(html, /class="archive-title-chevron"[^>]*aria-hidden="true"/);
});

test('yan menü performans ve analiz sonuçları bölümlerine uzanıyor', () => {
  assert.doesNotMatch(html, /class="main-nav-icon"/);
  assert.match(html, /<nav class="main-nav"[^>]*>[\s\S]*ARŞİV[\s\S]*Maç Merkezi[\s\S]*SSS/);
  assert.match(html, /href="#backtestPanel"[^>]*title="Back-Forward-Test"/);
  assert.match(html, /href="#exorAnalysisHistory"[^>]*title="Analiz Geçmişi"/);
  assert.match(html, /id="forwardValidationPanel"/);
});
