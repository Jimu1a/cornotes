const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { journalFeed, journalPageSize } = require('../dist/core/journal.js');

const date = (year, month, day, hour = 12) => new Date(year, month - 1, day, hour);
const block = (id, kind, props = {}) => ({ id, kind, text: '', caption: '', url: '', src: '', cover: '', ...props });
const note = (id, createdAt, props = {}) => ({ id, title: '', originals: [], source: 'mini', createdAt: +createdAt,
  updatedAt: +createdAt, blocks: [block(id + '-text', 'text', { text: id })], ...props });
const notebook = notes => ({ version: 1, notes, groups: [], memberships: [] });
const rows = journal => journal.months.flatMap(month => month.days.flatMap(day => day.rows));

test('journal groups local creation dates across months and years and labels today and yesterday', () => {
  const now = date(2026, 1, 1);
  const old = note('old', date(2025, 11, 5), { updatedAt: +now });
  const noon = note('noon', now);
  const morning = note('morning', date(2026, 1, 1, 9));
  const yesterday = note('yesterday', date(2025, 12, 31));
  const journal = journalFeed(notebook([old, morning, yesterday, noon]), 40, now);
  assert.deepEqual(journal.months.map(m => m.id), ['2026-01', '2025-12', '2025-11']);
  assert.equal(journal.months[0].days[0].label, '今天');
  assert.equal(journal.months[1].days[0].label, '昨天');
  assert.equal(journal.months[1].year, '2025 年');
  assert.deepEqual(rows(journal).map(r => [r.id, r.time]), [['noon','12:00'], ['morning','09:00'], ['yesterday','12:00'], ['old','12:00']]);
});

test('journal can reveal the next page without changing or duplicating the first page', () => {
  const now = date(2026, 12, 11);
  const data = notebook(Array.from({ length: 83 }, (_, i) => note('note-' + i, +now - i * 1000)).reverse());
  const first = journalFeed(data, journalPageSize, now);
  const second = journalFeed(data, 2 * journalPageSize, now);
  const all = journalFeed(data, 3 * journalPageSize, now);
  assert.equal(rows(first).length, 40);
  assert.equal(first.more, true);
  assert.deepEqual(rows(second).slice(0, 40), rows(first));
  assert.equal(new Set(rows(all).map(row => row.id)).size, 83);
  assert.equal(all.more, false);
});

test('one mixed note keeps its attachment identities, dimensions and caption in the journal projection', () => {
  const fixture = notebook([note('mixed', date(2026, 12, 11), { title: '一起收藏', blocks: [
    block('text', 'text', { text: '先看这段文字' }),
    block('portrait', 'image', { ratio: 0.6, caption: '竖图的补充', attachmentId: 'private-original' }),
    block('landscape', 'image', { ratio: 1.6 }), block('third', 'image', { ratio: 1.2 }),
    block('video', 'video', { title: '横屏视频', ratio: 2, caption: '竖图的补充' }),
    block('link', 'link', { title: '文章', url: 'https://mp.weixin.qq.com/s/article', caption: '文章简介' }),
  ] })]);
  const copy = structuredClone(fixture);
  const [row] = rows(journalFeed(fixture));
  assert.equal(row.kind, '混合');
  assert.deepEqual(row.body, [{id: 'text', text: '先看这段文字'}, {id: 'portrait', text: '竖图的补充'}]);
  assert.deepEqual(row.photoColumns.map(column => column.photos.map(photo => photo.id)), [['portrait'], ['landscape', 'third']]);
  assert.equal(row.photoColumns[0].photos[0].attachmentId, 'private-original');
  assert.equal(row.videos[0].caption, '');
  assert.equal(row.videos[0].ratio, 2);
  assert.equal(row.links[0].caption, '文章简介');
  assert.deepEqual(fixture, copy);
  const [onlyPortrait] = rows(journalFeed(notebook([note('portrait', date(2026, 12, 11), { blocks: [fixture.notes[0].blocks[1]] })])));
  assert.equal(onlyPortrait.portrait, true);
  assert.equal(onlyPortrait.photoColumns.length, 1);
});

test('native journal places title and body ahead of the media and leaves category views intact', () => {
  const template = readFileSync('dist/pages/index/journal.wxml', 'utf8');
  assert(template.indexOf('class="journal-body"') < template.indexOf('class="journal-photos'));
  assert(template.indexOf('class="journal-photos') < template.indexOf('class="journal-attachment"'));
  assert.match(template, /data-block="{{photo\.id}}" catchtap="tapBlock"/);
  const page = readFileSync('dist/pages/index/index.wxml', 'utf8');
  assert.match(page, /bindscrolltolower="extendJournal"/);
  assert.match(page, /wx:if="{{tab === 'all'}}" is="journal-rows"/);
  assert.match(page, /wx:else is="feed-items"/);
});
