import { serverAccount } from "@/lib/panel-server";
import { AccountShell } from "@/components/layout/account-shell";
import { NewEstablishment } from "@/components/features/panel/establishments/new-establishment";
import { listEstablishments } from "@/lib/account-auth";
export default async function Page() {
  const account = await serverAccount();
  const units = await listEstablishments(account.user_id);
  const limit = account.establishment_limit + account.additional_establishment_slots;
  const canCreate = !!account.account_id && !account.is_demo && units.filter((unit) => unit.role === "owner").length < limit;
  return (
    <AccountShell>
      <NewEstablishment canCreate={canCreate} />
    </AccountShell>
  );
}
