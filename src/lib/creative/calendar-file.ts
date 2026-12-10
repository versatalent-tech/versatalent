/** A booking's session as an iCalendar (.ics) file, in UTC so every calendar app agrees */

const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
// RFC 5545: escape backslash, semicolon, comma and newlines; fold lines at 75 octets
const text = (v: string) => v.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest, 'utf8') > 75) {
    let cut = 75;
    while (Buffer.byteLength(rest.slice(0, cut), 'utf8') > 75) cut--;
    out.push(rest.slice(0, cut));
    rest = ' ' + rest.slice(cut);
  }
  out.push(rest);
  return out.join('\r\n');
}

export function bookingCalendar(b: {
  id: string;
  reference: string;
  packageName: string;
  dayTitle: string;
  dayStatus: string;
  sessionStartsAt: string;
  sessionEndsAt: string;
  location: string | null;
  method: 'in_person' | 'remote';
}, now = new Date()): string {
  const description = [
    `${b.packageName} · booking ${b.reference}`,
    b.method === 'remote' ? 'Remote production: you don’t need to attend.' : null,
    b.dayStatus === 'confirmed' ? 'Production confirmed by VersaTalent.' : 'Awaiting confirmation by VersaTalent: check your booking page.',
  ]
    .filter(Boolean)
    .join('\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//VersaTalent Management Ltd//VersaTalent Creative//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${b.id}@creative.versatalent`,
    `DTSTAMP:${stamp(now.toISOString())}`,
    `DTSTART:${stamp(b.sessionStartsAt)}`,
    `DTEND:${stamp(b.sessionEndsAt)}`,
    `SUMMARY:${text(`VersaTalent Creative: ${b.dayTitle}`)}`,
    `DESCRIPTION:${text(description)}`,
    ...(b.location ? [`LOCATION:${text(b.location)}`] : []),
    `STATUS:${b.dayStatus === 'confirmed' ? 'CONFIRMED' : 'TENTATIVE'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}
