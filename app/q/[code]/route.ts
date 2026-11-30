import {NextRequest,NextResponse} from 'next/server';import {pool} from '@/lib/db';import {promotionLimit} from '@/lib/promotion';
export async function GET(req:NextRequest,{params}:{params:Promise<{code:string}>}){
 const {code}=await params;const headers={'Cache-Control':'no-store, private'};
 if(!/^[A-Za-z0-9_-]{16,64}$/.test(code))return NextResponse.json({error:'Link inválido'},{status:404,headers});
 if(!pool)return NextResponse.json({error:'Indisponível'},{status:503,headers});
 const {rows}=await pool.query(`SELECT x.id,x.slug,x.plan,x.slot FROM (SELECT l.id,l.code,l.is_active,l.target,t.slug,t.plan,row_number() OVER(PARTITION BY l.tenant_id ORDER BY l.created_at,l.id)::int AS slot FROM tenant_promotion_links l JOIN tenants t ON t.id=l.tenant_id) x WHERE x.code=$1 AND x.is_active=true AND x.target='agenda' LIMIT 1`,[code]);
 if(!rows.length)return NextResponse.json({error:'Link não disponível'},{status:404,headers});
 const limit=promotionLimit(rows[0].plan);if(limit!==null&&rows[0].slot>limit)return NextResponse.json({error:'Este ponto de divulgação está indisponível no plano atual do estabelecimento.'},{status:410,headers});
 await pool.query(`INSERT INTO tenant_promotion_daily_stats(link_id,day,hits) VALUES($1,CURRENT_DATE,1) ON CONFLICT(link_id,day) DO UPDATE SET hits=tenant_promotion_daily_stats.hits+1`,[rows[0].id]).catch(()=>{});
 const configuredOrigin=process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/,'');
 const isLocal=(value:string)=>/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(value);
 const publicOrigin=configuredOrigin&&!isLocal(configuredOrigin)?configuredOrigin:'https://folhaagenda.com.br';
 const response=NextResponse.redirect(new URL('/'+encodeURIComponent(rows[0].slug),publicOrigin),302);response.headers.set('Cache-Control','no-store, private');return response;
}
