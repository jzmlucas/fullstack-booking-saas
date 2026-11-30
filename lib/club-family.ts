import type { PoolClient } from 'pg';

export class ClubFamilyError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

type Membership = { id:string; customer_id:string; name:string; role:'holder'|'dependent'; benefits_enabled:boolean; created_at:string };

async function lockedSubscription(db:PoolClient, tenantId:string, subscriptionId:string) {
  const r=await db.query(`SELECT s.id,s.customer_id,s.status,p.max_members,p.policies
    FROM club_subscriptions s JOIN club_plans p ON p.tenant_id=s.tenant_id AND p.id=s.plan_id
    WHERE s.tenant_id=$1 AND s.id=$2 FOR UPDATE OF s`,[tenantId,subscriptionId]);
  if(!r.rowCount)throw new ClubFamilyError(404,'Assinatura não encontrada');
  return r.rows[0] as {id:string;customer_id:string;status:string;max_members:number|null;policies:Record<string,unknown>};
}

export async function listClubMembers(db:PoolClient,tenantId:string,subscriptionId:string):Promise<{members:Membership[];maxMembers:number|null;shareAllowed:boolean}> {
  const subscription=await lockedSubscription(db,tenantId,subscriptionId);
  const members=await db.query(`SELECT m.id,m.customer_id,c.name,m.role,m.benefits_enabled,m.created_at
    FROM club_subscription_members m JOIN customers c ON c.tenant_id=m.tenant_id AND c.id=m.customer_id
    WHERE m.tenant_id=$1 AND m.subscription_id=$2 ORDER BY CASE WHEN m.role='holder' THEN 0 ELSE 1 END,c.name`,[tenantId,subscriptionId]);
  return {members:members.rows,maxMembers:subscription.max_members,shareAllowed:subscription.policies?.share_benefits_with_dependents===true};
}

export async function addClubDependent(db:PoolClient,tenantId:string,subscriptionId:string,customerId:string,benefitsEnabled:boolean):Promise<Membership> {
  const sub=await lockedSubscription(db,tenantId,subscriptionId);
  if(['canceled','expired'].includes(sub.status))throw new ClubFamilyError(409,'Assinatura encerrada');
  if(sub.customer_id===customerId)throw new ClubFamilyError(409,'O titular já pertence à assinatura');
  if(benefitsEnabled && sub.policies?.share_benefits_with_dependents!==true)
    throw new ClubFamilyError(403,'O plano não permite compartilhar benefícios com dependentes');
  const customer=await db.query('SELECT id FROM customers WHERE tenant_id=$1 AND id=$2',[tenantId,customerId]);
  if(!customer.rowCount)throw new ClubFamilyError(404,'Cliente não encontrado neste estabelecimento');
  const count=await db.query('SELECT count(*)::int AS n FROM club_subscription_members WHERE tenant_id=$1 AND subscription_id=$2',[tenantId,subscriptionId]);
  // Count the subscription holder even if the initial checkout did not populate membership.
  const holder=await db.query(`SELECT 1 FROM club_subscription_members WHERE tenant_id=$1 AND subscription_id=$2 AND role='holder'`,[tenantId,subscriptionId]);
  const occupied=Number(count.rows[0].n)+(holder.rowCount?0:1);
  if(sub.max_members!==null && occupied>=sub.max_members)throw new ClubFamilyError(409,'Limite de membros do clube atingido');
  const inserted=await db.query(`INSERT INTO club_subscription_members(tenant_id,subscription_id,customer_id,role,benefits_enabled)
    VALUES($1,$2,$3,'dependent',$4)
    RETURNING id,customer_id,role,benefits_enabled,created_at`,[tenantId,subscriptionId,customerId,benefitsEnabled]);
  const name=await db.query('SELECT name FROM customers WHERE tenant_id=$1 AND id=$2',[tenantId,customerId]);
  return {...inserted.rows[0],name:name.rows[0].name};
}

export async function updateClubDependent(db:PoolClient,tenantId:string,subscriptionId:string,memberId:string,enabled:boolean) {
  const sub=await lockedSubscription(db,tenantId,subscriptionId);
  if(enabled && sub.policies?.share_benefits_with_dependents!==true)
    throw new ClubFamilyError(403,'O plano não permite compartilhar benefícios com dependentes');
  const result=await db.query(`UPDATE club_subscription_members SET benefits_enabled=$4,updated_at=now()
    WHERE tenant_id=$1 AND subscription_id=$2 AND id=$3 AND role='dependent'
    RETURNING id,customer_id,role,benefits_enabled`,[tenantId,subscriptionId,memberId,enabled]);
  if(!result.rowCount)throw new ClubFamilyError(404,'Dependente não encontrado');
  return result.rows[0];
}

export async function removeClubDependent(db:PoolClient,tenantId:string,subscriptionId:string,memberId:string) {
  await lockedSubscription(db,tenantId,subscriptionId);
  const result=await db.query(`DELETE FROM club_subscription_members
    WHERE tenant_id=$1 AND subscription_id=$2 AND id=$3 AND role='dependent' RETURNING id`,[tenantId,subscriptionId,memberId]);
  if(!result.rowCount)throw new ClubFamilyError(404,'Dependente não encontrado');
  return result.rows[0];
}
