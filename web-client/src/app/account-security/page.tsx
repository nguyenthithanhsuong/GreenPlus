"use client";
import AccountSecurity from "../../../../packages/support-ui/AccountSecurity";
import { useRouter } from "next/navigation";
import { useAuthStore } from "../../lib/stores/authStore";
export default function Page(){const router=useRouter();const setAuth=useAuthStore(s=>s.setAuth);return <AccountSecurity onLogin={data=>{setAuth({session:data.session,user:data.user,token:data.session.access_token});router.replace("/dashboard");}}/>;}
