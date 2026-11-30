import { z } from "zod";
import { EVENT_TYPES } from "@/lib/store/repo";

const int = (min = 1, max = 100_000_000) => z.coerce.number().int().min(min).max(max);

export const movieIdParam = z.object({ id: int() });

export const searchQuery = z.object({
  q: z.string().trim().max(80).optional(),
  genres: z
    .string()
    .max(200)
    .transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 5))
    .optional(),
  yearFrom: int(1880, 2100).optional(),
  yearTo: int(1880, 2100).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  minVotes: int(0, 100_000).optional(),
  sort: z.enum(["relevance", "rating", "popularity", "year"]).optional(),
  limit: int(1, 60).optional(),
  offset: int(0, 100_000).optional(),
});

export const suggestQuery = z.object({ q: z.string().trim().min(2).max(80) });

export const eventBody = z.object({
  clientEventId: z.uuid(),
  movieId: int(),
  type: z.enum(EVENT_TYPES),
  value: z.number().min(0.5).max(5).optional(),
  surface: z.string().max(40).optional(),
});

export const otpRequestBody = z.object({ email: z.string().max(254) });
export const otpVerifyBody = z.object({ email: z.string().max(254), code: z.string().max(12), next: z.string().max(300).optional() });
export const movieIdBody = z.object({ movieId: int() });
export const ratingBody = z.object({ rating: z.number().min(0.5).max(5).multipleOf(0.5) });
export const feedbackBody = z.object({ state: z.enum(["like", "not_interested"]) });
export const feedQuery = z.object({ limit: int(1, 40).optional() });
export const devLoginBody = z.object({ persona: z.enum(["member", "super_admin", "moderator", "analyst", "content_admin", "ml_admin"]) });
export const roleBody = z.object({ userId: z.string().min(1).max(64), role: z.enum(["super_admin", "content_admin", "ml_admin", "analyst", "moderator"]) });
