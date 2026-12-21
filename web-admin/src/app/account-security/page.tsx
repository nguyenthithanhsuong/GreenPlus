"use client";
import AccountSecurity from "../../../../packages/support-ui/AccountSecurity";
import { currentStaffSurface } from "../../lib/staff-surface";
import { useRouter } from "next/navigation";
import { useAuthStore } from "../../lib/stores/authStore";
export default function Page(){const router=useRouter();const setAuth=useAuthStore(s=>s.setAuth);return <AccountSecurity allowMfa={currentStaffSurface === "manager"} onLogin={data=>{setAuth({...data.session,role_name:data.role_name},{...data.user,role_name:data.role_name});router.replace("/dashboard");}}/>;}
