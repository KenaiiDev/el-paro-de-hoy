import { appIcon } from "@/lib/app-icon";

export const dynamicParams = false;

export function generateStaticParams() {
  return [{ size: "192" }, { size: "512" }];
}

export async function GET(_request: Request, { params }: { params: Promise<{ size: string }> }) {
  return appIcon(Number((await params).size));
}
