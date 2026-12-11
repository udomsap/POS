import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import { compressTransport } from "../lib/transport";
import { drainSaleEmails } from "../lib/sale-email";

import {drainLineOrders,receiveLineWebhook} from "../lib/line-orders";

export default {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    if(new URL(request.url).pathname==='/api/line/webhook'){
      return receiveLineWebhook(request,env).then(response=>{
        if(response.ok)ctx.waitUntil(drainLineOrders(env).catch(()=>console.error('LINE queue deferred')));
        return response;
      });
    }
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, async () => {
      let response=await handler.fetch(request,env,ctx);
      // The initial HTML now contains session-scoped data. Never share or store it.
      if(new URL(request.url).pathname==='/'){
        const headers=new Headers(response.headers);headers.set('Cache-Control','private, no-store');headers.append('Vary','Cookie');
        response=new Response(response.body,{status:response.status,statusText:response.statusText,headers});
      }
      // Dispatch after mutating API transactions complete. Failures never change the response.
      const pathname=new URL(request.url).pathname;
      const isMutation=request.method!=='GET'&&request.method!=='HEAD';
      if(isMutation&&pathname.startsWith('/api/'))ctx.waitUntil(drainSaleEmails(env).catch(()=>console.error('Email queue deferred')));
      if(isMutation&&pathname.startsWith('/api/')&&pathname!=='/api/line/test')ctx.waitUntil(drainLineOrders(env).catch(()=>console.error('LINE queue deferred')));
      return compressTransport(request,response);
    });
  },
  scheduled(_event: ScheduledEvent, env: Cloudflare.Env, ctx: ExecutionContext) {
    ctx.waitUntil(Promise.all([
      drainSaleEmails(env).catch(()=>console.error('Scheduled email queue deferred')),
      drainLineOrders(env).catch(()=>console.error('Scheduled LINE queue deferred')),
    ]));
  },
};
