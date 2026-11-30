import fs from 'node:fs';

const root = process.cwd();
const bookingFiles = ['lib/core/booking-engine/shared.ts', 'lib/core/booking-engine/holds.ts', 'lib/core/booking-engine/confirmation.ts', 'lib/core/booking-engine/rescheduling.ts', 'lib/core/booking-engine/staff-appointments.ts'];
const booking = bookingFiles.map((file) => fs.readFileSync(`${root}/${file}`, 'utf8')).join('\n');
const rescheduling = fs.readFileSync(`${root}/lib/core/booking-engine/rescheduling.ts`, 'utf8');
const agenda = fs.readFileSync(`${root}/app/painel/[tenantSlug]/agenda/page.tsx`, 'utf8');
const route = fs.readFileSync(`${root}/app/api/painel/appointments/route.ts`, 'utf8');

const tests = [];
function test(name, condition, detail = '') {
  tests.push({ name, ok: Boolean(condition), detail });
}

// SQL / PostgreSQL safety
const rescheduleSection = rescheduling.slice(rescheduling.indexOf('export async function rescheduleAtomic'), rescheduling.indexOf('export async function cancelAppointment'));
test('Reagendamento não usa OR com identificadores opcionais na query inicial', !rescheduleSection.includes('($2::text IS NULL OR cancel_token = $2)') && !rescheduleSection.includes('($3::uuid IS NULL OR id = $3::uuid)'));
test('Busca por appointmentId usa UUID explícito', /tenant_id = \$1::uuid\s+AND id = \$2::uuid/.test(rescheduleSection));
test('Busca por cancelToken usa texto explícito', /tenant_id = \$1::uuid\s+AND cancel_token = \$2::text/.test(rescheduleSection));
test('Lock de reagendamento é restrito à tabela appointments', /FOR UPDATE OF a/.test(rescheduleSection));
test('Conflito exclui o próprio appointment com UUID explícito', /id <> COALESCE\(\$5::uuid/.test(booking));

// Drag and drop safety
const dndSection = agenda.slice(agenda.indexOf('// ---- Drag and Drop handlers ----'), agenda.indexOf('// ---- Manual create ----'));
test('Drag-and-drop envia somente startAt/professionalId', /JSON\.stringify\(\{ id, startAt, professionalId \}\)/.test(agenda));
test('Drag-and-drop não faz atualização otimista', !dndSection.includes('setAppointments((prev) =>') || !/onDrop[\s\S]*setAppointments\(\(prev\)/.test(dndSection));
test('Drop exige confirmação antes de persistir o reagendamento', /setPendingDragReschedule\(\{ appointment: app, professionalId, startAt \}\)/.test(dndSection) && /confirmDragReschedule[\s\S]*?handleReschedule\(pendingDragReschedule\.appointment\.id/.test(agenda));
test('Somente agendamentos confirmados podem ser arrastados', /if \(app\.status !== "confirmed"\)/.test(dndSection));
test('Lixeira exige confirmação', /setPendingCancel\(app\)/.test(dndSection));
test('Drag-and-drop possui auto-scroll vertical da página', /window\.scrollBy\(\{ top: pageDelta/.test(agenda) && /requestAnimationFrame\(runAutoScroll\)/.test(agenda));
test('Drag-and-drop possui auto-scroll horizontal da grade', /calendarScrollRef/.test(agenda) && /container\.scrollLeft \+= horizontalDelta/.test(agenda));
test('Ações rápidas aparecem somente para confirmados', /const isConfirmed = app\.status === "confirmed"/.test(agenda));

// API authority / tenant isolation
test('PATCH usa tenantId da sessão', /auth\.user\.tenantId/.test(route));
test('PATCH de reagendamento passa pelo BookingEngine', /BookingEngine\.rescheduleAtomic/.test(route));
test('Cancelamento passa pelo BookingEngine', /BookingEngine\.updateStatus/.test(route));
test('Exclusão passa pelo BookingEngine e usa DELETE', /export async function DELETE/.test(route) && /BookingEngine\.deleteAppointment/.test(route));
test('Exclusão usa tenantId da sessão', /auth\.user\.tenantId/.test(route));
test('Agenda oferece cancelamento com confirmação', /requestCancelAppointment\(app\)/.test(agenda) && /title="Cancelar"/.test(agenda));
test('Token real de gestão (64 hex) é aceito pelo schema', /\^\(\?:\[a-f0-9\]\{64\}/i.test(fs.readFileSync(`${root}/lib/schemas.ts`, 'utf8')));

let failed = 0;
console.log('='.repeat(72));
console.log('TESTES ESTÁTICOS — DRAG & DROP / REAGENDAMENTO');
console.log('='.repeat(72));
for (const t of tests) {
  console.log(`${t.ok ? 'PASS' : 'FAIL'}  ${t.name}${t.detail ? ` — ${t.detail}` : ''}`);
  if (!t.ok) failed++;
}
console.log(`\nResultado: ${tests.length - failed}/${tests.length} testes passaram.`);
if (failed) process.exitCode = 1;
