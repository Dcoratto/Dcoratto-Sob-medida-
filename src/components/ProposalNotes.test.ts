import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ProposalNotes} from './ProposalNotes';

const renderNotes = (note: string, environments?: string[]) =>
  renderToStaticMarkup(createElement(ProposalNotes, {note, environments}));

test('reorganiza os materiais e os ambientes nas observações de uma versão antiga', () => {
  const original =
    'Materiais definidos por ambiente: Gourmet — Granito Living — Lâmina Hall, mureta — Quartzo ' +
    'Área-base por ambiente: —. Hall — — • Parede: 325 × 300 cm — 1 un. ' +
    '• Blocos: 40 × 25 cm — 4 un. Gourmet — — • Ilha: 120 × 80 cm — 1 un. Critérios: Medidas a confirmar.';
  const html = renderNotes(original, ['Gourmet', 'Living', 'Hall']);

  assert.match(html, /<h4[^>]*>Materiais definidos por ambiente:<\/h4>/);
  assert.match(html, /<li[^>]*>Living — Lâmina<\/li>/);
  assert.match(html, /<li[^>]*>Hall, mureta — Quartzo<\/li>/);
  assert.match(html, /<h4[^>]*>Hall<\/h4>/);
  assert.match(html, /<li[^>]*>Blocos: 40 × 25 cm — 4 un\.<\/li>/);
  assert.match(html, /<h4[^>]*>Gourmet<\/h4>/);
  assert.match(html, /<p[^>]*>Critérios: Medidas a confirmar\.<\/p>/);
  assert.doesNotMatch(html, /Área-base|m²/);
});

test('separa parágrafos, títulos e marcadores com as quebras de linha já disponíveis', () => {
  const html = renderNotes('Entrega a combinar.\r\n\r\nLavabo\r\n- Tampo\r\n- Saia\r\n\r\nConferir na obra.', ['Lavabo']);

  assert.match(html, /<p[^>]*>Entrega a combinar\.<\/p>/);
  assert.match(html, /<h4[^>]*>Lavabo<\/h4>/);
  assert.match(html, /<ul[^>]*><li[^>]*>Tampo<\/li><li[^>]*>Saia<\/li><\/ul>/);
  assert.match(html, /<p[^>]*>Conferir na obra\.<\/p>/);
});

test('mostra uma nota curta como texto e mantém HTML escapado', () => {
  const html = renderNotes('Pagamento à vista. <img src=x onerror=alert(1)>');

  assert.match(html, /<p[^>]*>Pagamento à vista\. &lt;img src=x onerror=alert\(1\)&gt;<\/p>/);
  assert.doesNotMatch(html, /<img|<ul|<h4/);
});
