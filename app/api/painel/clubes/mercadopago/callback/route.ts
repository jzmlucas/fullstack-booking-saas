import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { exchangeMpCode, verifyMpState } from "@/lib/club-mercadopago-oauth";
export async function GET(req:NextRequest) {
 const state=req.nextUrl.searchParams.get("state")||"";
 const cookie=req.cookies.get("club_mp_oauth_state")?.value||"";
 const code=req.nextUrl.searchParams.get("code")||"";
 const result=new URL("/painel/clubes/integracoes",req.url);
 try {
  if(!pool||!code||!state||!cookie||state!==cookie)throw new Error("Invalid authorization");
  const verified=verifyMpState(state);
  const headers=new Headers(req.headers);headers.set("x-establishment-slug",verified.tenantSlug);
  const scopedRequest=new NextRequest(req,{headers});
  const auth=await requireAuth(scopedRequest,["owner"]);
  if("errorResponse" in auth)throw new Error("Invalid session");
  if(verified.tenantId!==auth.user.tenantId||verified.userId!==auth.user.id)throw new Error("Account mismatch");
  await exchangeMpCode(pool,verified.tenantId,code);
  result.searchParams.set("mp","connected");
  result.pathname=`/painel/${encodeURIComponent(verified.tenantSlug)}/clubes/integracoes`;
 }catch{result.searchParams.set("mp","error");}
 const response=NextResponse.redirect(result);
 response.cookies.set("club_mp_oauth_state","",{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/api/painel/clubes/mercadopago",maxAge:0});
 return response;
}
