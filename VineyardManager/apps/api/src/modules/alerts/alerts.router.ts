import { Router, type Request } from "express";
import { z } from "zod";
import { getAuthUser, requireSetup } from "../auth/auth.middleware.js";
import {
  previewWeatherAlertEmail,
  sendTestWeatherAlert,
} from "./alerts.send.js";

export const vineyardAlertsRouter = Router({ mergeParams: true });

const vineyardIdParam = z.string().uuid();
const sendTestBody = z.object({
  to: z.string().trim().email().optional(),
});
const previewQuery = z.object({
  format: z.enum(["html", "text", "json"]).optional().default("html"),
});

/**
 * Preview the combined weather-alert email. Power User only. Sends nothing.
 */
vineyardAlertsRouter.get(
  "/preview",
  requireSetup,
  async (req: Request<{ vineyardId: string }>, res) => {
    const vineyardId = vineyardIdParam.parse(req.params.vineyardId);
    const { format } = previewQuery.parse(req.query);
    const rendered = await previewWeatherAlertEmail(vineyardId);
    if (format === "json") {
      res.json({
        data: {
          subject: rendered.subject,
          alerts: rendered.alerts,
        },
      });
      return;
    }
    res.setHeader("X-Alert-Subject", encodeURIComponent(rendered.subject));
    if (format === "text") {
      res.type("text/plain; charset=utf-8").send(rendered.text);
      return;
    }
    res.setHeader(
      "Content-Security-Policy",
      "sandbox; default-src 'none'; style-src 'unsafe-inline'",
    );
    res.type("text/html; charset=utf-8").send(rendered.html);
  },
);

/**
 * Send ONE test weather-alert email. Power User only.
 * In ALERT_MAIL_MODE=test the recipient must be on DIGEST_TEST_RECIPIENTS.
 */
vineyardAlertsRouter.post(
  "/send-test",
  requireSetup,
  async (req: Request<{ vineyardId: string }>, res) => {
    const vineyardId = vineyardIdParam.parse(req.params.vineyardId);
    const body = sendTestBody.parse(req.body ?? {});
    const result = await sendTestWeatherAlert({
      vineyardId,
      caller: getAuthUser(req),
      to: body.to,
    });
    res.json({ data: result });
  },
);
