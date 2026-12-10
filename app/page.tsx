import RecoveryBoundary from './recovery-boundary';
import POS from './pos';
import {startupScript} from '@/lib/startup';
export const dynamic='force-dynamic';
export const revalidate=0;
export default function Home(){
 // Start the same-origin session/catalog check while modules download, including
 // entry from external links where SameSite cookies may be absent on navigation.
 // D1 and private catalog data never block or inflate this initial HTML.
 return <><script dangerouslySetInnerHTML={{__html:startupScript}}/><RecoveryBoundary><POS/></RecoveryBoundary></>;
}
