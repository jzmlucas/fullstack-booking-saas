import { enforceRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { processClubAsaasWebhook } from '@/lib/club-asaas-webhook';
export const runtime = 'nodejs';
export async function POST(request: NextRequest) {
  const rate = await enforceRateLimit(request, RATE_LIMITS.webhook);
  if (!rate.allowed) return rateLimitResponse(rate);
  const token=request.headers.get('asaas-access-token') || '';
  if (token.length<32 || token.length>512) return NextResponse.json({error:'Unauthorized'},{status:401});
  const raw=await request.text();
  if (Buffer.byteLength(raw,'utf8')>256*1024) return NextResponse.json({error:'Payload too large'},{status:413});
  let body:unknown;
  try { body=JSON.parse(raw); } catch {return NextResponse.json({error:'Invalid JSON'},{status:400});}
  try {
    if (!pool) {
      return NextResponse.json(
        { error: 'Database unavailable' },
        { status: 503 }
      );
    }

    const result=await processClubAsaasWebhook(pool,token,body);
    return NextResponse.json({result:result.result},{status:result.http});
  } catch(error) {
    if(error instanceof Error && error.message.startsWith('Invalid')) return NextResponse.json({error:'Invalid payload'},{status:400});
    console.error('Club webhook processing failed',error instanceof Error?error.message:'Unknown error');
    return NextResponse.json({error:'Processing failed'},{status:503});
  }
}
