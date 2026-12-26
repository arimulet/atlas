"use client";

import { SkillsTooltip } from "@/components/SkillsTooltip";

interface ProjectedSkillsTooltipProps {
  skills: Record<string, number>;
  previousSkills?: Record<string, number>;
  week: number;
  calendarLabel?: string;
}

export function ProjectedSkillsTooltip({
  skills,
  previousSkills,
  week,
  calendarLabel
}: ProjectedSkillsTooltipProps) {
  const moment = calendarLabel ?? `after ${week} weeks`;

  return (
    <SkillsTooltip
      skills={skills}
      previousSkills={previousSkills}
      title={`Projected skills · ${moment}`}
      triggerLabel={`Show projected skills ${moment}`}
    />
  );
}
