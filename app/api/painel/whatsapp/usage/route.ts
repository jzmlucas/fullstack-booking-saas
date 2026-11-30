import {NextRequest,NextResponse} from "next/server";import {requireAuth} from "@/lib/auth";import {pool} from "@/lib/db";
export async function GET(request:NextRequest){const a=await requireAuth(request);if("errorResponse"in a)return a.errorResponse;if(!pool)return NextResponse.json({error:"Serviço temporariamente indisponível. Tente novamente em instantes."},{status:503});
const {rows}=await pool.query(`SELECT t.plan,p.name plan_name,p.monthly_message_limit limit_messages,t.cycle_started_at,t.cycle_ends_at,COALESCE(c.used_messages,0) used_messages,COALESCE(c.reserved_messages,0) reserved_messages FROM tenants t JOIN whatsapp_plans p ON p.code=t.plan LEFT JOIN LATERAL(SELECT * FROM whatsapp_message_cycles WHERE tenant_id=t.id ORDER BY cycle_started_at DESC LIMIT 1)c ON true WHERE t.id=$1`,[a.user.tenantId]);
const history=await pool.query(`SELECT cycle_started_at,cycle_ends_at,plan_code,used_messages,limit_messages FROM whatsapp_message_cycles WHERE tenant_id=$1 ORDER BY cycle_started_at DESC LIMIT 12`,[a.user.tenantId]);
const queue=await pool.query(`SELECT
  COUNT(*) FILTER (WHERE status IN ('pending','dispatching','queued'))::int pending,
  COUNT(*) FILTER (WHERE status='blocked_billing')::int blocked_billing,
  COUNT(*) FILTER (WHERE status='blocked_quota')::int blocked_quota,
  COUNT(*) FILTER (WHERE status='failed')::int failed
 FROM whatsapp_job_outbox WHERE tenant_id=$1 AND created_at>NOW()-INTERVAL '30 days'`,[a.user.tenantId]);
const recent=await pool.query(`SELECT template,status,error_message,created_at,sent_at
 FROM whatsapp_messages WHERE tenant_id=$1 AND direction='OUT'
 ORDER BY created_at DESC LIMIT 10`,[a.user.tenantId]);
return NextResponse.json({current:rows[0]||null,history:history.rows,queue:queue.rows[0],recent:recent.rows});}
