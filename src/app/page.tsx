import FiveLinesApp from '@/components/FiveLinesApp';
import { getPublicStories } from '@/lib/stories';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const stories = getPublicStories();
  return <FiveLinesApp stories={stories} />;
}
