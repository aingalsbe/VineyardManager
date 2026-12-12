import { varietyLookupRequestSchema } from "@vineyard/shared";
import { Router, type Request } from "express";
import { z } from "zod";
import { HttpError } from "../../middleware/error-handler.js";
import { requireSetup } from "../auth/auth.middleware.js";
import { lookupVarietyForVineyard } from "./variety-lookup.service.js";

export const vineyardAssistantRouter = Router({ mergeParams: true });

const vineyardIdParam = z.string().uuid();

function parseVineyardId(req: Request): string {
  const parsed = vineyardIdParam.safeParse(req.params.vineyardId);
  if (!parsed.success) {
    throw new HttpError(400, "VALIDATION_ERROR", "Invalid vineyardId");
  }
  return parsed.data;
}

vineyardAssistantRouter.post(
  "/variety-lookup",
  requireSetup,
  async (req, res, next) => {
    try {
      const vineyardId = parseVineyardId(req);
      const body = varietyLookupRequestSchema.parse(req.body);
      const data = await lookupVarietyForVineyard(vineyardId, body.variety);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  },
);
