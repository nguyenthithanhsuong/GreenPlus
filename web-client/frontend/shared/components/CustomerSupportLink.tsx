"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { customerSupportHref } from "../support-navigation";
import { useCustomerLocation } from "../useCustomerLocation";

type Props = Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & { href: string };

/** Preserve the page that opened support, including through the floating AI. */
export default function CustomerSupportLink({ href, ...props }: Props) {
  const source = useCustomerLocation();
  const router = useRouter();
  const destination = customerSupportHref(href, source);
  return <Link {...props} href={destination} onNavigate={(event) => {
    // Capture query changes made immediately before clicking as well.
    const latest = customerSupportHref(href, `${location.pathname}${location.search}${location.hash}`);
    if (latest !== destination) {
      event.preventDefault();
      router.push(latest);
    }
  }} />;
}
