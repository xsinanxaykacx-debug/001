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

test('arşiv bölümü varsayılan olarak görünür ve erişilebilir kalır', () => {
  assert.match(html, /<section class="card" id="arsivTablosu">/);
  assert.match(html, /<div class="archive-section-content" id="archiveSectionContent">/);
  assert.doesNotMatch(html, /id="archiveSectionContent"[^>]*hidden/);
  assert.match(html, /id="archiveImportButton"/);
  assert.match(html, /id="archiveExportButton"/);
  assert.doesNotMatch(html, /id="archiveSectionToggle"/);
});

test('ana gezinme güncel EXOR bölümlerine bağlanıyor', () => {
  assert.doesNotMatch(html, /class="main-nav-icon"/);
  const navStart = html.indexOf('<nav class="main-nav"');
  const navEnd = html.indexOf("</nav>", navStart);
  const nav = navStart >= 0 && navEnd > navStart ? html.slice(navStart, navEnd) : "";
  for (const label of ["ARŞİV", "Bülten", "Filtreler", "Analiz", "Analiz Depo", "Oran Keşfi", "Sık Sorulan Sorular"]) {
    assert.ok(nav.includes(label), `ana gezinmede ${label} bağlantısı bulunmalı`);
  }
  assert.doesNotMatch(nav, /Maç Merkezi/);
  assert.match(html, /id="backtestPanel"/);
  assert.match(html, /href="#exorAnalysisHistory"/);
  assert.match(html, /id="forwardValidationPanel"/);
});

test('nav labels overlay icons without resizing navigation items', () => {
  const baseCss = readFileSync(new URL('../dist/css/base.css', import.meta.url), 'utf8');
  const polish = baseCss.split('/* EXOR navigation polish: reveal labels without changing the nav layout. */')[1] || '';
  assert.match(polish, /flex: 0 0 44px/);
  assert.match(polish, /width: 44px/);
  assert.match(polish, /\.nav-label\s*\{[\s\S]*?position: absolute/);
  assert.match(polish, /transform: translate\(-50%, -50%\) scale\(1\)/);
  assert.doesNotMatch(polish, /transition:\s*flex-basis/);
  assert.match(polish, /@media \(max-width: 700px\)/);
  assert.match(polish, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(polish, /transition: none !important/);
});

test('tema düğmesi inline onclick kullanmadan ES module listener ile çalışıyor', () => {
  assert.ok(!html.includes('id="themeToggle" class="theme-icon-btn" onclick='));
  const main = readFileSync(new URL('../dist/js/main.js', import.meta.url), 'utf8');
  assert.ok(main.includes('document.getElementById("themeToggle")?.addEventListener("click", uiTheme.temaDegistir);'));
});

test('Oran Keşfi bağımsız ve gömülü stiller ortak token paletini kullanıyor', () => {
  const tokens = readFileSync(new URL('../dist/css/tokens.css', import.meta.url), 'utf8');
  const standalone = readFileSync(new URL('../dist/css/odds-explorer.css', import.meta.url), 'utf8');
  const embedded = readFileSync(new URL('../dist/css/oran-kesif-embed.css', import.meta.url), 'utf8');
  const required = ['--ex-bg', '--ex-surface', '--ex-surface-2', '--ex-border', '--ex-border-strong', '--ex-text', '--ex-muted', '--ex-primary', '--ex-primary-hover', '--ex-warning', '--ex-accent', '--ex-danger'];
  for (const token of required) {
    assert.ok(tokens.includes(token + ':'), 'tokens.css tanımı eksik: ' + token);
    assert.ok(standalone.includes('var(' + token + ')'), 'bağımsız CSS token kullanmıyor: ' + token);
    assert.ok(embedded.includes('var(' + token + ')'), 'gömülü CSS token kullanmıyor: ' + token);
  }
  for (const legacy of ['--bg:', '--panel:', '--panel2:', '--line:', '--green:', '--orange:', '--blue:', '--red:']) assert.ok(!standalone.includes(legacy), 'bağımsız CSS eski palet tanımı içeriyor: ' + legacy);
  for (const legacy of ['--bg:', '--panel:', '--panel2:', '--line:', '--green:', '--orange:', '--blue:', '--red:']) assert.ok(!embedded.includes(legacy), 'gömülü CSS eski palet tanımı içeriyor: ' + legacy);
  const page = readFileSync(new URL('../dist/oran-kesif.html', import.meta.url), 'utf8');
  assert.ok(page.includes('css/tokens.css'));
});
