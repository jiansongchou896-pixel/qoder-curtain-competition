// 窗帘之约 Edge Function 入口。_qoder/ 由平台在部署前提供，不打进上传包。
import {
  createDatabaseClient,
  createSiteContext,
  requireUser,
  errorResponse,
  BackendError,
} from './_qoder/backend.mjs';
import { createPlatformActorResolver } from './identity.mjs';
import { application } from './routes.mjs';

const db = createDatabaseClient();

// Gateway-only ingress 尚未在本环境验证。保持 false 时业务路由 fail closed
// （503 ingress_unverified）；只有完成真实网关入口/绕过验证后，部署负责人才可置 true。
const GATEWAY_INGRESS_VERIFIED = false;

const resolveActor = createPlatformActorResolver({
  db,
  requireUser,
  BackendError,
  ingressVerified: GATEWAY_INGRESS_VERIFIED,
});

const handle = application({ db, BackendError, resolveActor });

Deno.serve(async request => {
  let context;
  try {
    context = createSiteContext(request);
    return await handle(context);
  } catch (error) {
    return errorResponse(error, context?.requestId);
  }
});
