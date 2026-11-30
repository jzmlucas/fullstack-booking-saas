import { NextRequest,NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
export async function GET(req:NextRequest) {
 const auth=await requireAuth(req,["owner"]);
 if("errorResponse" in auth)return auth.errorResponse;
 if(!pool)return NextResponse.json({error:"Serviço temporariamente indisponível. Tente novamente em instantes."},{status:503});
 const {rows}=await pool.query("SELECT enabled,connected_at,access_token_expires_at FROM club_merchant_mercadopago_accounts WHERE tenant_id=$1",[auth.user.tenantId]);
 const account=rows[0];
 return NextResponse.json({connected:account?.enabled===true,connectedAt:account?.connected_at||null,tokenNeedsRefresh:account?.enabled===true && new Date(account.access_token_expires_at).getTime()<=Date.now()+120000,paymentsEnabled:process.env.CLUB_MP_CHECKOUT_ENABLED==='true'});
}
