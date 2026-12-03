"use client";
import AccountSecurity from "../../../../packages/support-ui/AccountSecurity";
import { useRouter } from "next/navigation";
export default function Page(){const router=useRouter();return <AccountSecurity onLogin={data=>{void data;router.replace("/");router.refresh();}}/>;}
