
const API_BASE = 'https://hupera-ai.hatchable.site/api';
let memoryAdminToken: string | null = null;

type ApiResponse = {
  success?: boolean;
  error?: string;
  [key: string]: unknown;
};

async function request<T extends ApiResponse>(
  url: string,
  options: RequestInit = {},
  authenticated = false
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');

  if (authenticated) {
    const token = await getToken();
    if (!token) throw new Error('Please sign in again.');

    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(url, { ...options, headers });
  const data = await response.json().catch(() => ({})) as T;

  // Only the workspace bridge validates the core Hupera mobile session.
  // Other authenticated endpoints may have narrower membership/feature gates;
  // their 401 responses must not erase the device's valid mobile session.
  if (response.status === 401 && authenticated && url.includes('/api/upriai-bridge')) {
    await clearToken();
  }

  if (!response.ok) {
    const error = new Error(data.error || 'Something went wrong. Please try again.') as Error & { status?: number; code?: string };
    error.status = response.status;
    error.code = String((data as any).code || '');
    throw error;
  }

  return data;
}

export async function getToken(): Promise<string | null> {
  return memoryAdminToken;
}

export async function clearToken(): Promise<void> {
  memoryAdminToken = null;
}

export async function sendOtp(email: string) {
  return request<{
    success: boolean;
    challengeId: string;
    email: string;
    expiresInSeconds: number;
    resendAfterSeconds: number;
    error?: string;
  }>(`${API_BASE}/hupera-mobile-auth`, {
    method: 'POST',
    body: JSON.stringify({
      action: 'send',
      email: email.trim().toLowerCase()
    })
  });
}

export async function verifyOtp(
  email: string,
  challengeId: string,
  otp: string
) {
  const result = await request<{
    success: boolean;
    accessToken: string;
    email: string;
    expiresIn: number;
    error?: string;
  }>(`${API_BASE}/hupera-mobile-auth`, {
    method: 'POST',
    body: JSON.stringify({
      action: 'verify',
      email: email.trim().toLowerCase(),
      challengeId,
      otp: otp.trim()
    })
  });

  if (!result.accessToken) {
    throw new Error('Sign-in did not return a valid session.');
  }

  memoryAdminToken = result.accessToken;

  return result;
}

export async function sendAdminSignupCode(email:string) {
  return request<{success:boolean;challengeId:string;email:string}>(`${API_BASE}/hupera-mobile-auth`,{
    method:'POST',body:JSON.stringify({action:'signup_send',email:email.trim().toLowerCase()})
  });
}
export async function completeAdminSignup(input:{email:string;challengeId:string;otp:string;ownerName:string;businessName:string;industry:string;businessPhone:string;website?:string;description?:string}) {
  const result=await request<{success:boolean;accessToken:string;organization:any;error?:string}>(`${API_BASE}/hupera-mobile-auth`,{
    method:'POST',body:JSON.stringify({action:'signup_verify',email:input.email.trim().toLowerCase(),challengeId:input.challengeId,otp:input.otp,owner_name:input.ownerName,business_name:input.businessName,industry:input.industry,business_phone:input.businessPhone,website:input.website||'',description:input.description||''})
  });
  if(!result.accessToken)throw new Error('Provider registration did not return a secure session.');
  memoryAdminToken=result.accessToken;
  return result;
}

export async function getHuperaResource<T extends ApiResponse>(
  resource: string,
  params: Record<string, string> = {}
): Promise<T> {
  const query = new URLSearchParams({ resource, ...params });

  return request<T>(
    `${API_BASE}/upriai-bridge?${query.toString()}`,
    {},
    true
  );
}

export async function postHuperaAction<T extends ApiResponse>(
  action: string,
  payload: Record<string, unknown> = {}
): Promise<T> {
  return request<T>(
    `${API_BASE}/upriai-bridge`,
    {
      method: 'POST',
      body: JSON.stringify({ action, ...payload })
    },
    true
  );
}
export async function getCashfreeSubscription(orderId?: string) {
  const query = orderId ? '?order_id=' + encodeURIComponent(orderId) : '';
  return request<any>(`${API_BASE}/cashfree-mobile-subscription${query}`, {}, true);
}

export async function createCashfreeSubscriptionOrder(cycle: 'monthly' | 'annually') {
  return request<any>(`${API_BASE}/cashfree-mobile-subscription`, {
    method: 'POST',
    body: JSON.stringify({ cycle })
  }, true);
}

export async function exchangeMobileCode(code: string): Promise<void> {
  const response = await fetch(`${API_BASE}/hupera-mobile-session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });

  const data = await response.json().catch(() => ({})) as {
    accessToken?: string;
    error?: string;
  };

  if (!response.ok || !data.accessToken) {
    throw new Error(data.error || 'Mobile login failed');
  }

  memoryAdminToken = data.accessToken;
}

let memoryPatientToken: string | null = null;
type PatientResponse = { success?: boolean; error?: string; [key:string]: unknown };
async function patientRequest<T extends PatientResponse>(path:string,options:RequestInit={},authenticated=true):Promise<T>{
  const headers=new Headers(options.headers);headers.set('Content-Type','application/json');
  if(authenticated){const token=await getPatientToken();if(!token)throw new Error('Please sign in to your patient account.');headers.set('Authorization',`Bearer ${token}`);}
  const response=await fetch(`${API_BASE}${path}`,{...options,headers});
  const data=await response.json().catch(()=>({})) as T;
  if(!response.ok){if(response.status===401&&authenticated)await clearPatientToken();throw new Error(data.error||'Patient service is temporarily unavailable.');}
  return data;
}
export async function getPatientToken():Promise<string|null>{return memoryPatientToken;}
export async function clearPatientToken():Promise<void>{memoryPatientToken=null;}
export async function logoutPatient():Promise<void>{
  const token=await getPatientToken();
  if(token){try{await patientRequest<any>('/patient-auth',{method:'POST',body:JSON.stringify({action:'logout'})});}catch{}}
  await clearPatientToken();
}
export async function sendPatientOtp(email:string){
  return patientRequest<{success:boolean;challenge_id:string;email:string;expires_in_seconds:number;resend_after_seconds:number;error?:string}>('/patient-auth',{method:'POST',body:JSON.stringify({action:'send_otp',email:email.trim().toLowerCase()})},false);
}
export async function verifyPatientOtp(email:string,challengeId:string,otp:string){
  const result=await patientRequest<{success:boolean;access_token:string;patient:any;expires_in:number;error?:string}>('/patient-auth',{method:'POST',body:JSON.stringify({action:'verify_otp',email:email.trim().toLowerCase(),challenge_id:challengeId,otp:otp.trim()})},false);
  if(!result.access_token)throw new Error('Patient sign-in did not return a secure session.');
  memoryPatientToken=result.access_token;
  return result;
}
export async function getPatientPortal(){
  return patientRequest<{success:boolean;patient:any;appointments:any[];payments:any[];conversations:any[];messages:any[];notifications:any[]}>('/patient-portal');
}
export async function postPatientPortalAction(action:string,payload:Record<string,unknown>={}){
  return patientRequest<any>('/patient-portal',{method:'POST',body:JSON.stringify({action,...payload})});
}
export async function getPatientDirectory(q='',category='All'){
  const query=new URLSearchParams();if(q.trim())query.set('q',q.trim());if(category&&category!=='All')query.set('category',category);
  return patientRequest<{providers:any[]}>('/patient-directory?'+query.toString(),{},false);
}
export async function getPublicBooking(workspace:string,date='',serviceId='',resourceId=''){
  const query=new URLSearchParams({workspace});if(date)query.set('date',date);if(serviceId)query.set('service_id',serviceId);if(resourceId)query.set('resource_id',resourceId);
  return patientRequest<any>('/public-booking?'+query.toString(),{},false);
}
export async function createPublicBooking(workspace:string,payload:Record<string,unknown>){
  return patientRequest<any>('/public-booking?workspace='+encodeURIComponent(workspace),{method:'POST',body:JSON.stringify(payload)},false);
}
