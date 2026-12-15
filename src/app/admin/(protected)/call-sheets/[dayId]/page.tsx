import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getTeamSession } from '@/lib/middleware/auth';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { canOpenCallSheet, getCallSheet } from '@/lib/db/repositories/creative-running';
import { PrintButton } from './PrintButton';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Call sheet', robots: { index: false, follow: false } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
const date = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const KIND: Record<string, string> = { session: 'Session', break: 'Break', buffer: 'Buffer', setup: 'Set-up', pack_down: 'Pack-down' };

/**
 * The day's call sheet: times, studio, crew, models and each session's brief
 * and garments. Admins and the day's crew only. Customers' contact details
 * are never on it; crew phone numbers only where they agreed.
 */
export default async function CallSheetPage({ params }: { params: Promise<{ dayId: string }> }) {
  const { dayId } = await params;
  const session = await getTeamSession();
  if (!session) redirect('/admin/login');
  if (!UUID.test(dayId) || !(await isFeatureEnabled('creative_admin'))) notFound();
  if (!(await canOpenCallSheet({ id: session.userId ?? '', role: session.role }, dayId))) notFound();
  const sheet = await getCallSheet(dayId);
  if (!sheet) notFound();
  const { day } = sheet;

  return (
    <main className="mx-auto max-w-4xl bg-white p-6 text-sm text-gray-900 print:p-0" data-testid="call-sheet">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-gray-500">VersaTalent Creative · Call sheet</p>
          <h1 className="text-2xl font-bold">{day.title}</h1>
          <p>
            {date(day.startsAt)} · {time(day.startsAt)}–{time(day.endsAt)}
            {day.theme ? ` · ${day.theme}` : ''}
          </p>
          {day.status === 'cancelled' && <p className="font-semibold text-red-700">This day is cancelled.</p>}
        </div>
        <PrintButton />
      </div>

      <section className="mb-5 break-inside-avoid">
        <h2 className="mb-1 border-b text-base font-semibold">Studio</h2>
        {sheet.location ? (
          <p>
            <strong>{sheet.location.name}</strong>
            {sheet.location.address ? `, ${sheet.location.address}` : ''}
            {sheet.location.city ? `, ${sheet.location.city}` : ''}
            {sheet.location.accessNotes && <span className="block text-gray-700">Access: {sheet.location.accessNotes}</span>}
          </p>
        ) : (
          <p>No studio set yet.</p>
        )}
        <p className="text-gray-700">
          Set-up {day.setupMinutes} min before the first session · pack-down {day.packDownMinutes} min after the last.
        </p>
      </section>

      <section className="mb-5 break-inside-avoid">
        <h2 className="mb-1 border-b text-base font-semibold">Crew</h2>
        {sheet.crew.length ? (
          <table className="w-full">
            <tbody>
              {sheet.crew.map((c, i) => (
                <tr key={i} className="border-b">
                  <td className="py-1 pr-2 font-medium">{c.name}</td>
                  <td className="py-1 pr-2">{c.role}</td>
                  <td className="py-1 pr-2">{time(c.startsAt)}–{time(c.endsAt)}</td>
                  <td className="py-1 pr-2">{c.phone ?? ''}</td>
                  <td className="py-1 text-gray-500">{c.status === 'proposed' ? 'to be confirmed' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>No crew yet.</p>
        )}
      </section>

      <section className="mb-5 break-inside-avoid">
        <h2 className="mb-1 border-b text-base font-semibold">Models</h2>
        <p>{sheet.models.length ? sheet.models.map((m) => m.name).join(', ') : 'No models yet.'}</p>
      </section>

      <section className="mb-5 break-inside-avoid">
        <h2 className="mb-1 border-b text-base font-semibold">Running order</h2>
        <table className="w-full">
          <tbody>
            {sheet.schedule.map((s, i) => (
              <tr key={i} className="border-b">
                <td className="w-32 py-1 pr-2">{time(s.startsAt)}–{time(s.endsAt)}</td>
                <td className="py-1">{KIND[s.kind] ?? s.kind}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="mb-2 border-b text-base font-semibold">Sessions</h2>
        {sheet.sessions.length === 0 && <p>No confirmed bookings yet.</p>}
        {sheet.sessions.map((s, i) => (
          <article key={i} className="mb-4 break-inside-avoid rounded border p-3" data-testid="call-sheet-session">
            <h3 className="font-semibold">
              {time(s.startsAt)}–{time(s.endsAt)} · {s.brand ?? 'Brand not given'} · {s.packageName}
            </h3>
            <p>
              Models: {s.models.length ? s.models.join(', ') : 'to be cast'} · products {s.method === 'remote' ? 'sent to us' : 'brought on the day'}
            </p>
            {s.brief ? (
              <div className="mt-2 space-y-1">
                <p className="text-xs uppercase text-gray-500">Brief ({s.brief.status})</p>
                {s.brief.objectives && <p><strong>Aims:</strong> {s.brief.objectives}</p>}
                {s.brief.shotList && <p className="whitespace-pre-line"><strong>Shots:</strong> {s.brief.shotList}</p>}
                {s.brief.mustHaves && <p><strong>Must-haves:</strong> {s.brief.mustHaves}</p>}
              </div>
            ) : (
              <p className="mt-2 text-amber-800">No brief yet.</p>
            )}
            {s.garments.length > 0 && (
              <div className="mt-2">
                <p className="text-xs uppercase text-gray-500">Garments</p>
                <ul className="list-disc pl-5">
                  {s.garments.map((g, j) => (
                    <li key={j}>
                      {g.name} × {g.quantity}
                      {g.received !== null ? ` · ${g.received} received` : ' · not received'}
                      {g.storage ? ` · ${g.storage}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </article>
        ))}
      </section>
    </main>
  );
}
