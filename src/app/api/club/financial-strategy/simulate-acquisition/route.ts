import { NextRequest } from "next/server";
import { z } from "zod";
import { simulatePlayerAcquisitionApplication } from "@atlas/application";
import { getEffectiveClubId, handleApiError, jsonResponse } from "@/lib/api-helper";

const simulateAcquisitionInputSchema = z
  .object({
    targetPosition: z.enum(["GK", "DEF", "MID", "ATT"]).optional(),
    targetLevels: z
      .partialRecord(
        z.enum(["keeper", "defender", "playmaker", "striker", "pace", "technique", "passing"]),
        z.number().int().min(0).max(18)
      )
      .optional(),
    amount: z.number().min(0).optional().nullable(),
    estimatedPrice: z.number().min(0).optional().nullable(),
    weeklyWage: z.number().min(0).optional().nullable(),
    weeklyWageCurrency: z.string().optional().nullable(),
    wage: z.number().min(0).optional().nullable(),
    age: z.number().min(15).max(50).optional().nullable(),
    position: z.string().optional().nullable(),
    observedPosition: z.string().optional().nullable(),
    skills: z.record(z.string(), z.number()).optional().nullable(),
    excludedSkills: z
      .array(
        z.enum([
          "stamina",
          "pace",
          "technique",
          "passing",
          "keeper",
          "defender",
          "playmaker",
          "striker"
        ])
      )
      .optional(),
    name: z.string().optional().nullable(),
    playerId: z.number().optional().nullable()
  })
  .transform((data) => ({
    targetPosition: data.targetPosition,
    targetLevels: data.targetLevels,
    amount: data.amount ?? data.estimatedPrice ?? null,
    weeklyWage: data.weeklyWage ?? data.wage ?? null,
    weeklyWageCurrency: data.weeklyWageCurrency ?? null,
    age: data.age ?? null,
    position: data.position ?? data.observedPosition ?? null,
    skills: data.skills ?? {},
    excludedSkills: data.excludedSkills ?? [],
    name: data.name ?? null,
    playerId: data.playerId ?? null
  }));

export async function POST(request: NextRequest) {
  try {
    const clubId = await getEffectiveClubId();
    const rawBody = await request.json();
    const input = simulateAcquisitionInputSchema.parse(rawBody);
    const result = await simulatePlayerAcquisitionApplication(clubId, input);
    return jsonResponse(result);
  } catch (error) {
    return handleApiError(error);
  }
}
