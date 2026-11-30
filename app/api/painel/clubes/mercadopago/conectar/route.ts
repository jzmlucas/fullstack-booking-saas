import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { createMpState, mpAuthorizationUrl } from "@/lib/club-mercadopago-oauth";
export async function GET(req:NextRequest) {
 const slug=req.nextUrl.searchParams.get("estabelecimento")||"";
 if(!/^[a-z0-9-]{1,100}$/.test(slug))return NextResponse.json({error:"Estabelecimento inválido."},{status:400});
 const headers=new Headers(req.headers);headers.set("x-establishment-slug",slug);
 const scopedRequest=new NextRequest(req,{headers});
 const auth=await requireAuth(scopedRequest,["owner"]);
 if("errorResponse" in auth)return auth.errorResponse;
 try {
  const state=createMpState(auth.user.tenantId,auth.user.id,auth.user.tenantSlug);
  const res=NextResponse.redirect(mpAuthorizationUrl(state));
  res.cookies.set("club_mp_oauth_state",state,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/api/painel/clubes/mercadopago",maxAge:600});
  return res;
 }catch{return NextResponse.json({error:"Integração Mercado Pago não configurada."},{status:503});}
}
