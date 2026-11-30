import { NextRequest,NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { securityHeaders } from '@/lib/security';
import { CLUB_PORTAL_COOKIE,clubPortalCookieOptions,hashClubPortalToken,validClubPortalToken } from '@/lib/club-portal';
import { CLUB_CUSTOMER_COOKIE,clubCustomerCookieOptions } from '@/lib/club-customer-account';
export async function POST(req:NextRequest) {
 const token=req.cookies.get(CLUB_PORTAL_COOKIE)?.value;
 if(pool && validClubPortalToken(token)) await pool.query('UPDATE club_portal_sessions SET revoked_at=NOW() WHERE token_hash=$1',[hashClubPortalToken(token)]);
 const customerToken=req.cookies.get(CLUB_CUSTOMER_COOKIE)?.value;
 if(pool && validClubPortalToken(customerToken)) await pool.query('UPDATE club_customer_sessions SET revoked_at=NOW() WHERE token_hash=$1',[hashClubPortalToken(customerToken)]);
 const response=securityHeaders(NextResponse.json({success:true}));
 response.cookies.set(CLUB_PORTAL_COOKIE,'',{...clubPortalCookieOptions,maxAge:0});
 response.cookies.set(CLUB_CUSTOMER_COOKIE,'',{...clubCustomerCookieOptions,maxAge:0});
 return response;
}
