import type { Contact, ContactAddress } from '../types/contacts';

function csvEscape(val?: string | null): string {
  const str = String(val ?? '');
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function getContactAddresses(c: Contact): ContactAddress[] {
  if (c.addresses && c.addresses.length > 0) return c.addresses;
  return c.address ? [c.address] : [];
}

/**
 * Eksporterer kontakter til UTF-8 CSV (med BOM så Excel åbner æøå korrekt).
 */
export function exportContactsToCsv(contacts: Contact[]): string {
  const headers = [
    'Full Name',
    'First Name',
    'Last Name',
    'Nickname',
    'Organization',
    'Job Title',
    'Email 1',
    'Email 2',
    'Phone 1',
    'Phone 2',
    'Home Street',
    'Home Postal Code',
    'Home City',
    'Home Country',
    'Work Street',
    'Work Postal Code',
    'Work City',
    'Work Country',
    'Birthday',
    'Anniversary',
    'Website',
    'Groups',
    'Notes',
    'Favorite'
  ];

  const rows: string[] = [headers.join(',')];

  for (const c of contacts) {
    const addrs = getContactAddresses(c);
    const homeAddr = addrs.find((a) => a.type !== 'work') || addrs[0];
    const workAddr = addrs.find((a) => a.type === 'work') || (addrs.length > 1 ? addrs[1] : undefined);

    const cols = [
      c.fullName,
      c.firstName,
      c.lastName,
      c.nickname || '',
      c.organization || '',
      c.title || '',
      c.emails?.[0]?.value || '',
      c.emails?.[1]?.value || '',
      c.phones?.[0]?.value || '',
      c.phones?.[1]?.value || '',
      homeAddr?.street || '',
      homeAddr?.postalCode || '',
      homeAddr?.city || '',
      homeAddr?.country || '',
      workAddr?.street || '',
      workAddr?.postalCode || '',
      workAddr?.city || '',
      workAddr?.country || '',
      c.birthday || '',
      c.anniversary || '',
      c.website || '',
      (c.categories || []).join('; '),
      c.notes || '',
      c.starred ? 'TRUE' : 'FALSE'
    ];
    rows.push(cols.map(csvEscape).join(','));
  }

  return `\uFEFF${rows.join('\r\n')}\r\n`;
}

function parseCsvRows(rawCsv: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const text = rawCsv.replace(/^\uFEFF/, '');

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

function escVcard(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Konverterer en importeret CSV-fil (Excel, Google Kontakter, Outlook eller Brogaard CSV) til vCard 3.0 tekst.
 */
export function parseCsvToVcf(csvText: string): string {
  const firstLine = (csvText.replace(/^\uFEFF/, '').split(/\r?\n/)[0] || '');
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const rows = parseCsvRows(csvText, delimiter);
  if (rows.length < 2) return '';

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const colIdx = (aliases: string[]): number =>
    headers.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));

  const iFull = colIdx(['full name', 'display name', 'navn', 'visningsnavn', 'name']);
  const iFirst = colIdx(['first name', 'fornavn', 'given name']);
  const iLast = colIdx(['last name', 'efternavn', 'family name', 'surname']);
  const iNick = colIdx(['nickname', 'kaldenavn']);
  const iOrg = colIdx(['organization', 'company', 'firma', 'organisation']);
  const iTitle = colIdx(['job title', 'title', 'stilling', 'titel']);
  const iMail1 = colIdx(['email 1', 'e-mail 1', 'e-mail-adresse', 'email', 'e-mail']);
  const iMail2 = colIdx(['email 2', 'e-mail 2', 'other email']);
  const iPhone1 = colIdx(['phone 1', 'mobile', 'mobil', 'telefon 1', 'telefon', 'phone']);
  const iPhone2 = colIdx(['phone 2', 'work phone', 'telefon 2', 'arbejdstelefon']);
  const iHStreet = colIdx(['home street', 'privat gade', 'gade', 'street', 'adresse']);
  const iHZip = colIdx(['home postal', 'privat postnr', 'postnr', 'postal', 'zip']);
  const iHCity = colIdx(['home city', 'privat by', 'by', 'city']);
  const iHCountry = colIdx(['home country', 'privat land', 'land', 'country']);
  const iWStreet = colIdx(['work street', 'arbejde gade', 'firmagade']);
  const iWZip = colIdx(['work postal', 'arbejde postnr']);
  const iWCity = colIdx(['work city', 'arbejde by']);
  const iWCountry = colIdx(['work country', 'arbejde land']);
  const iBday = colIdx(['birthday', 'fødselsdag']);
  const iAnniv = colIdx(['anniversary', 'mærkedag', 'bryllupsdag']);
  const iWeb = colIdx(['website', 'hjemmeside', 'url']);
  const iGroups = colIdx(['groups', 'categories', 'grupper', 'tags']);
  const iNotes = colIdx(['notes', 'noter', 'bemærkninger']);
  const iFav = colIdx(['favorite', 'starred', 'favorit']);

  const vcards: string[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const val = (idx: number): string => (idx >= 0 && idx < row.length ? row[idx].trim() : '');

    const first = val(iFirst);
    const last = val(iLast);
    const mail1 = val(iMail1);
    const mail2 = val(iMail2);
    const phone1 = val(iPhone1);
    const phone2 = val(iPhone2);
    const org = val(iOrg);
    const full =
      val(iFull) || [first, last].filter(Boolean).join(' ').trim() || org || mail1 || phone1;
    if (!full) continue;

    const uid =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `csv-${Date.now()}-${r}`;

    const lines: string[] = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `UID:${uid}`,
      `FN:${escVcard(full)}`,
      `N:${escVcard(last)};${escVcard(first)};;;`
    ];
    if (val(iNick)) lines.push(`NICKNAME:${escVcard(val(iNick))}`);
    if (org) lines.push(`ORG:${escVcard(org)}`);
    if (val(iTitle)) lines.push(`TITLE:${escVcard(val(iTitle))}`);
    if (mail1) lines.push(`EMAIL;TYPE=INTERNET,HOME,PREF:${mail1}`);
    if (mail2 && mail2 !== mail1) lines.push(`EMAIL;TYPE=INTERNET,WORK:${mail2}`);
    if (phone1) lines.push(`TEL;TYPE=CELL,PREF:${phone1}`);
    if (phone2 && phone2 !== phone1) lines.push(`TEL;TYPE=WORK:${phone2}`);

    const hs = val(iHStreet);
    const hz = val(iHZip);
    const hc = val(iHCity);
    const hco = val(iHCountry);
    if (hs || hz || hc || hco) {
      lines.push(`ADR;TYPE=HOME:;;${escVcard(hs)};${escVcard(hc)};;${escVcard(hz)};${escVcard(hco)}`);
    }

    const ws = val(iWStreet);
    const wz = val(iWZip);
    const wc = val(iWCity);
    const wco = val(iWCountry);
    if (ws || wz || wc || wco) {
      lines.push(`ADR;TYPE=WORK:;;${escVcard(ws)};${escVcard(wc)};;${escVcard(wz)};${escVcard(wco)}`);
    }

    const bday = val(iBday);
    if (/^\d{4}-\d{2}-\d{2}$/.test(bday)) lines.push(`BDAY:${bday}`);
    const anniv = val(iAnniv);
    if (/^\d{4}-\d{2}-\d{2}$/.test(anniv)) lines.push(`ANNIVERSARY:${anniv}`);
    if (val(iWeb)) lines.push(`URL:${val(iWeb)}`);

    const fav = ['true', '1', 'yes', 'ja'].includes(val(iFav).toLowerCase());
    const cats = val(iGroups)
      .split(/[;,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (fav && !cats.some((c) => c.toLowerCase() === 'starred')) cats.push('Starred');
    if (cats.length > 0) lines.push(`CATEGORIES:${cats.map(escVcard).join(',')}`);
    if (fav) lines.push('X-FAVORITE:TRUE');
    if (val(iNotes)) lines.push(`NOTE:${escVcard(val(iNotes))}`);
    lines.push('END:VCARD');

    vcards.push(lines.join('\r\n'));
  }

  return vcards.join('\r\n');
}
