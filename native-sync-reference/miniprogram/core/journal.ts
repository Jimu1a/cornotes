import { host, labels, type Block, type Kind, type Notebook } from './model';

export const journalPageSize = 40;
const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (date: Date) => [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
const keyText = (value = '') => value.normalize('NFC').replace(/\s+/gu, ' ').trim();

function photoColumns(photos: Block[]) {
  const columns = [{ id: 'left', photos: [] as Block[] }, { id: 'right', photos: [] as Block[] }];
  const heights = [0, 0];
  for (const photo of photos) {
    const side = heights[0] <= heights[1] ? 0 : 1;
    columns[side].photos.push(photo);
    heights[side] += 1 / (photo.ratio && photo.ratio > 0 ? photo.ratio : 1.15);
  }
  return photos.length === 1 ? columns.slice(0, 1) : columns;
}

export function journalFeed(data: Notebook, limit = journalPageSize, now = new Date()) {
  type Entry = ReturnType<typeof entry>;
  type Day = { id: string; label: string; day: string; month: string; rows: Entry[] };
  type Month = { id: string; label: string; year: string; days: Day[] };
  const months: Month[] = [];
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const order = data.notes.filter(note => note.blocks.length)
    .sort((a, b) => b.createdAt - a.createdAt || b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  function entry(note: Notebook['notes'][number], index: number, date?: Date) {
    const textBlocks = note.blocks.filter(b => b.kind === 'text');
    const photos = note.blocks.filter(b => b.kind === 'image');
    const videos = note.blocks.filter(b => b.kind === 'video');
    const links = note.blocks.filter(b => b.kind === 'link');
    const title = keyText(note.title);
    const seen = new Set([title, ...textBlocks.map(b => keyText(b.text))]);
    const caption = (b: Block) => {
      const key = keyText(b.caption);
      if (!key || seen.has(key)) return '';
      seen.add(key);
      return b.caption;
    };
    const body = [
      ...textBlocks.filter(b => keyText(b.text) && keyText(b.text) !== title).map(b => ({ id: b.id, text: b.text })),
      ...photos.map(b => ({ id: b.id, text: caption(b) })).filter(b => b.text),
    ];
    const videoCards = videos.map(b => ({
      ...b, title: keyText(b.title) === title ? '' : b.title, caption: caption(b),
      ratio: b.ratio && b.ratio > 0 ? b.ratio : 16 / 9,
    }));
    const linkCards = links.map(b => ({
      ...b, title: b.title || host(b.url) || '链接', host: host(b.url).replace(/^www\./, ''), caption: caption(b),
    }));
    const kinds: Kind[] = [];
    if (photos.length) kinds.push('image');
    if (videos.length) kinds.push('video');
    if (links.length) kinds.push('link');
    const kind = kinds.length > 1 ? '混合' : photos.length && textBlocks.length ? '图文' : kinds.length ? labels[kinds[0]] : '文字';
    return {
      id: note.id, index, title: note.title, body, photoColumns: photoColumns(photos),
      photoCount: photos.length, portrait: photos.length === 1 && !!photos[0].ratio && photos[0].ratio < .87,
      videos: videoCards, links: linkCards, kind,
      time: date ? pad(date.getHours()) + ':' + pad(date.getMinutes()) : '时间未记',
      ariaTitle: note.title || body[0]?.text.slice(0, 30) || '打开记录',
    };
  }
  order.slice(0, limit).forEach((note, index) => {
    const raw = new Date(note.createdAt);
    const date = note.createdAt > 0 && Number.isFinite(raw.getTime()) ? raw : undefined;
    const day = date ? dayKey(date) : 'undated';
    const monthKey = date ? day.slice(0, 7) : 'undated';
    let month = months[months.length - 1];
    if (month?.id !== monthKey) {
      month = {
        id: monthKey, label: date ? date.getMonth() + 1 + ' 月' : '日期未记',
        year: date && date.getFullYear() !== now.getFullYear() ? date.getFullYear() + ' 年' : '', days: [],
      };
      months.push(month);
    }
    let group = month.days[month.days.length - 1];
    if (group?.id !== day) {
      const label = day === dayKey(now) ? '今天' : day === dayKey(yesterday) ? '昨天' : '';
      group = { id: day, label, day: date ? String(date.getDate()) : '', month: date ? date.getMonth() + 1 + '月' : '', rows: [] };
      month.days.push(group);
    }
    group.rows.push(entry(note, index, date));
  });
  return { months, more: order.length > limit };
}
