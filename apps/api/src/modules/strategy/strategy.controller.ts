import type { StrategySseEvent } from "@applyflow/shared";
import type { RequestHandler } from "express";
import { getAuthenticatedUserId } from "../../utils/requestContext.js";
import type { StrategyService } from "./strategy.service.js";

function writeSseEvent(res: Parameters<RequestHandler>[1], event: StrategySseEvent): void {
  res.write(`event: ${event.type}\n`);
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

export function createStrategyController(strategyService: StrategyService) {
  const startExecution: RequestHandler = async (req, res) => {
    const execution = await strategyService.startExecution(
      getAuthenticatedUserId(req),
      req.body,
    );
    res.status(201).json({ execution });
  };

  const listExecutions: RequestHandler = async (req, res) => {
    const rawJobId = typeof req.query.jobId === "string" ? req.query.jobId.trim() : "";
    const jobId = rawJobId.length > 0 ? rawJobId : undefined;
    const executions = await strategyService.listExecutions(
      getAuthenticatedUserId(req),
      jobId,
    );
    res.status(200).json({ executions });
  };

  const getExecution: RequestHandler = async (req, res) => {
    const execution = await strategyService.getExecution(
      getAuthenticatedUserId(req),
      String(req.params.executionId),
    );
    res.status(200).json({ execution });
  };

  const streamExecution: RequestHandler = async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    const executionId = String(req.params.executionId);

    // Verify ownership before switching response headers to SSE.
    await strategyService.getExecution(userId, executionId);

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    let closed = false;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let unsubscribe: () => void = () => undefined;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      unsubscribe();
      if (!res.writableEnded) {
        res.end();
      }
    };

    req.on("close", cleanup);

    const subscription = await strategyService.subscribeToStream(userId, executionId, (event) => {
      if (closed || res.writableEnded) return;
      writeSseEvent(res, event);
      if (
        event.type === "approval_required" ||
        event.type === "execution_completed" ||
        event.type === "execution_error"
      ) {
        cleanup();
      }
    });
    unsubscribe = subscription.unsubscribe;

    if (!closed) {
      heartbeatTimer = setInterval(() => {
        if (closed || res.writableEnded) {
          cleanup();
          return;
        }
        writeSseEvent(res, {
          type: "heartbeat",
          executionId,
          timestamp: new Date().toISOString(),
        });
      }, 15_000);
    }
  };

  const approveExecution: RequestHandler = async (req, res) => {
    const execution = await strategyService.approveExecution(
      getAuthenticatedUserId(req),
      String(req.params.executionId),
      req.body,
    );
    res.status(200).json({ execution });
  };

  const regenerateEmail: RequestHandler = async (req, res) => {
    const execution = await strategyService.regenerateEmail(
      getAuthenticatedUserId(req),
      String(req.params.executionId),
      req.body,
    );
    res.status(200).json({ execution });
  };

  return {
    startExecution,
    listExecutions,
    getExecution,
    streamExecution,
    approveExecution,
    regenerateEmail,
  };
}
