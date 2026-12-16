import { ShareViewerClient } from "./share-viewer-client";

interface PageProps {
  params: Promise<{ token: string }>;
}

export default async function CompartidoPage({ params }: PageProps) {
  const { token } = await params;
  return <ShareViewerClient token={token} />;
}
