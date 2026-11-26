import { MediaViewer } from '@/components/media-viewer';

export default async function MediaViewerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MediaViewer id={id} />;
}
