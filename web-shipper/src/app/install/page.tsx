import InstallGuide from "../../frontend/pwa/InstallGuide";
export const metadata = { title: "Cài ứng dụng GreenPlus Shipper" };

export default async function InstallPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const back =
    query.returnTo === "/login" || query.returnTo === "/profile"
      ? query.returnTo
      : "/";
  return <InstallGuide back={back} />;
}
