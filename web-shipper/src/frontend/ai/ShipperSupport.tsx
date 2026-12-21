"use client";
import SupportWorkspace, {
  type SupportEntry,
} from "../support/SupportWorkspace";
export default function ShipperSupport(props: SupportEntry) {
  return <SupportWorkspace {...props} />;
}
