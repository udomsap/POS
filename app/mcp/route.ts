import {handleMcp} from '@/lib/mcp-server';
export const dynamic='force-dynamic';
export const POST=handleMcp;
export function GET(){return new Response(null,{status:405,headers:{Allow:'POST','Cache-Control':'no-store'}});}
