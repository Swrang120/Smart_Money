import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const JADUPE_TOKEN = Deno.env.get("JADUPE_API_TOKEN") || "";
const SUCCESS_STATUSES = new Set(
  (Deno.env.get("JADUPE_SUCCESS_STATUSES") || "success,successful,paid,completed,captured")
    .split(",").map((v) => v.trim().toLowerCase()).filter(Boolean)
);
const ALLOWED_ORIGINS = new Set([
  "https://smart-money-navy.vercel.app",
  "https://smart-money-swrang120.vercel.app",
  "https://smart-money-git-main-swrang120.vercel.app",
  "https://smart-money.wasmer.app",
  "https://smart-money-learning-platform.web.app",
  "https://swrang120.github.io"
]);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://smart-money-learning-platform.web.app",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
});
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const PRICES: Record<string, number> = {
  "Basic":299,"Basic Package":299,"Max Pro":4499,"Max Pro Package":4499,
  "Starter":289,"Starter Package":289,"Intermediate":560,"Intermediate Package":560,
  "Expert":1149,"Expert Package":1149,"Master":2499,"Master Package":2499,
  "Brahmastra":5499,"Brahmastra Package":5499,"Premium Pro":10997,"Premium Pro Package":10997,
  "Smart Launchpad":289,"Skill Builder":560,"Creator Lab":1149,"Pro Studio":2499,"Growth Suite":5499,"All Access":10997
};
const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type":"application/json", "Cache-Control":"no-store" } });

async function jadupe(path: string, method: "GET" | "POST", body?: unknown) {
  if (!JADUPE_TOKEN) throw new Error("JaduPe API token is not configured on the server.");
  const response = await fetch("https://jadupe.com/api/" + path, {
    method,
    headers: { Authorization: "Bearer " + JADUPE_TOKEN, "Content-Type":"application/json", Accept:"application/json" },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) throw new Error(payload?.message || "JaduPe API request failed.");
  return payload;
}
function validBuyer(b: Record<string, unknown>) {
  return String(b.full_name||"").trim().length >= 2 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(b.email||"").trim()) &&
    /^[0-9]{10}$/.test(String(b.mobile||"").trim()) &&
    /^SM-smart[a-zA-Z0-9]+$/i.test(String(b.referral_id||"").trim());
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ ok:false, error:"Method not allowed." },405,origin);
  try {
    const body = await req.json();
    const action = String(body.action || "").toLowerCase();

    if (action === "create") {
      const buyer = {
        full_name:String(body.full_name||"").trim(),
        email:String(body.email||"").trim().toLowerCase(),
        mobile:String(body.mobile||"").trim(),
        referral_id:String(body.referral_id||"").trim()
      };
      const packageName = String(body.package_name||"").trim();
      const amount = Number(body.amount);
      if (!validBuyer(buyer)) return json({ok:false,error:"Registration details are invalid."},400,origin);
      if (!PRICES[packageName] || amount !== PRICES[packageName]) return json({ok:false,error:"Package amount does not match the selected package."},400,origin);

      const {data:referrer,error:refError}=await db.from("profiles").select("user_id").eq("referral_id",buyer.referral_id).limit(1).maybeSingle();
      if(refError) throw refError;
      if(!referrer) return json({ok:false,error:"Referral ID does not exist."},400,origin);
      // Return to the same origin that started checkout so its sessionStorage
      // checkout state survives the JaduPe redirect. GitHub Pages uses a project path.
      const redirectOrigin = origin && ALLOWED_ORIGINS.has(origin)
        ? origin
        : "https://smart-money-learning-platform.web.app";
      const redirectUrl = redirectOrigin === "https://swrang120.github.io"
        ? "https://swrang120.github.io/Smart_Money/payment.html"
        : redirectOrigin + "/payment.html";
      const created = await jadupe("transactions/create","POST",{
        type:"any",user_name:buyer.full_name,user_email:buyer.email,user_mobile:buyer.mobile,amount,redirect_url:redirectUrl
      });
      const txnId = String(created?.data?.txnId ?? "").trim();
      const paymentLink = String(created?.data?.paymentLink ?? "").trim();
      if (!/^[A-Za-z0-9_-]{5,80}$/.test(txnId) || !/^https:\/\/jadupe\.com\/pay\//i.test(paymentLink)) {
        throw new Error("JaduPe returned an invalid transaction reference or payment link.");
      }
      const {error:insertError}=await db.from("jadupe_payment_intents").insert({
        txn_id:txnId,full_name:buyer.full_name,email:buyer.email,mobile:buyer.mobile,referral_id:buyer.referral_id,
        package_name:packageName,amount,payment_link:paymentLink,status:"initiated"
      });
      if(insertError) throw insertError;
      return json({ok:true,txn_id:txnId,payment_link:paymentLink},200,origin);
    }

    if (action === "verify") {
      const txnId=String(body.txn_id||"").trim();
      const email=String(body.email||"").trim().toLowerCase();
      if(!/^[A-Za-z0-9_-]{5,80}$/.test(txnId)||!/^\S+@\S+\.\S+$/.test(email)) return json({ok:false,error:"Invalid JaduPe transaction details."},400,origin);
      const {data:intent,error:intentError}=await db.from("jadupe_payment_intents").select("*").eq("txn_id",txnId).eq("email",email).maybeSingle();
      if(intentError) throw intentError;
      if(!intent) return json({ok:false,error:"JaduPe transaction was not found for this checkout."},404,origin);
      if(intent.payment_request_id) return json({ok:true,pending:true,payment_request_id:intent.payment_request_id,txn_id:txnId},200,origin);

      const checked=await jadupe("check-payment-status","POST",{txn_id:txnId});
      const tx=checked?.data?.transaction;
      if(!tx) return json({ok:false,error:"JaduPe did not return transaction details."},502,origin);
      const providerStatus=String(tx.status||"").trim().toLowerCase();
      const amountOk=Number(tx.amount)===Number(intent.amount);
      const emailOk=String(tx.user_email||"").trim().toLowerCase()===intent.email;
      const mobileOk=String(tx.user_mobile||"").replace(/\D/g,"")===intent.mobile;
      if(!amountOk||!emailOk||!mobileOk) return json({ok:false,error:"JaduPe transaction details do not match this checkout. Please contact support."},409,origin);
      if(!SUCCESS_STATUSES.has(providerStatus)) {
        await db.from("jadupe_payment_intents").update({status:providerStatus||"unknown",updated_at:new Date().toISOString()}).eq("txn_id",txnId);
        return json({ok:true,paid:false,status:providerStatus||"pending",message:"JaduPe has not confirmed a successful payment yet. Check again after completing payment."},200,origin);
      }

      const {data:existingProfile,error:profileError}=await db.from("profiles").select("user_id").ilike("email",intent.email).limit(1).maybeSingle();
      if(profileError) throw profileError;
      if(existingProfile) return json({ok:false,error:"An account already exists for this email. Please use the login page."},409,origin);
      const {data:existingRequest,error:requestError}=await db.from("payment_requests").select("id").ilike("email",intent.email).in("status",["Pending","Approved"]).limit(1).maybeSingle();
      if(requestError) throw requestError;
      if(existingRequest) return json({ok:false,error:"A payment request already exists for this email."},409,origin);
      const {data:existingMobile,error:mobileError}=await db.from("profiles").select("user_id").eq("mobile",intent.mobile).limit(1).maybeSingle();
      if(mobileError) throw mobileError;
      if(existingMobile) return json({ok:false,error:"An account already exists for this mobile number."},409,origin);

      const {data:createdRequest,error:insertError}=await db.from("payment_requests").insert({
        user_id:null,full_name:intent.full_name,email:intent.email,mobile:intent.mobile,referral_id:intent.referral_id,
        package_name:intent.package_name,package_type:intent.package_name,package_price:Number(intent.amount),amount:Number(intent.amount),
        transaction_id:null,jadupe_txn_id:txnId,payment_status:"Pending",status:"Pending",
        admin_note:"JaduPe payment verified server-side; awaiting Smart Money team package approval.",
        screenshot_name:null,screenshot_url:null,is_deleted:false,payment_method:"JaduPe"
      }).select("id").single();
      if(insertError) {
        if(insertError.code==="23505") {
          const {data:dup}=await db.from("payment_requests").select("id").eq("jadupe_txn_id",txnId).maybeSingle();
          if(dup) return json({ok:true,pending:true,payment_request_id:dup.id,txn_id:txnId},200,origin);
        }
        throw insertError;
      }
      await db.from("jadupe_payment_intents").update({status:"verified_pending_review",payment_request_id:createdRequest.id,updated_at:new Date().toISOString()}).eq("txn_id",txnId);
      return json({ok:true,paid:true,pending:true,payment_request_id:createdRequest.id,txn_id:txnId,message:"Payment verified. Smart Money team approval is still required."},200,origin);
    }
    return json({ok:false,error:"Unsupported action."},400,origin);
  } catch (error) {
    console.error("jadupe-payment:",error?.message||error);
    return json({ok:false,error:error?.message||"JaduPe payment request failed."},500,origin);
  }
});
