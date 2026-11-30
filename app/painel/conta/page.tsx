import { serverAccount } from "@/lib/panel-server";
import { AccountShell } from "@/components/layout/account-shell";
import { AccountSecurity } from "@/components/features/auth/account-security";
import { listEstablishments } from "@/lib/account-auth";
export default async function Page() {
  const a = await serverAccount();
  const units = await listEstablishments(a.user_id);
  const limit = a.establishment_limit + a.additional_establishment_slots;
  return (
    <AccountShell>
      <h1 className="text-3xl font-bold text-ink">Minha conta</h1>
      <p className="mt-2 text-muted">Dados do responsável, estabelecimentos e segurança de acesso.</p>
      <dl className="my-8 grid max-w-4xl gap-5 rounded-2xl border border-line bg-white p-6 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-muted">Responsável</dt>
          <dd>{a.name}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted">E-mail</dt>
          <dd>{a.email}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted">CPF/CNPJ</dt>
          <dd>
            {a.document ? `***${a.document.slice(-4)}` : "Não configurado"}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Limite de estabelecimentos</dt>
          <dd>
            {a.account_id ? `${units.filter((u) => u.role === "owner").length} de ${limit}` : "Acesso como membro"}
          </dd>
        </div>
        <div><dt className="text-sm text-muted">Teste gratuito</dt><dd>{a.trial_used_at ? "Já utilizado nesta conta" : "Disponível para o primeiro estabelecimento elegível"}</dd></div>
        <div><dt className="text-sm text-muted">Estabelecimentos vinculados</dt><dd>{units.length}</dd></div>
      </dl>
      <p className="mb-8 max-w-3xl text-sm text-muted">
        O CPF/CNPJ identifica sua conta. O teste gratuito é concedido uma única
        vez, ao primeiro estabelecimento elegível.
      </p>
      <AccountSecurity />
    </AccountShell>
  );
}
