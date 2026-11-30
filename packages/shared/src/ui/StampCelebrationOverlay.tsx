"use client";

import React from "react";
import { getStampPreset } from "../quest-card-presets";
import { StampSeal } from "./RizalStampCircle";

interface StampCelebrationOverlayProps {
  visible: boolean;
  taskNumber?: number;
  studentName?: string;
  stampId?: string;
}

export function StampCelebrationOverlay({
  visible,
  taskNumber,
  studentName,
  stampId,
}: StampCelebrationOverlayProps) {
  if (!visible) return null;

  const preset = getStampPreset(stampId);

  return (
    <div className="pointer-events-none fixed inset-0 z-[80] flex items-center justify-center">
      <div className="relative flex flex-col items-center">
        <span
          aria-hidden="true"
          style={{ borderColor: preset.bgColor }}
          className="animate-ink-burst absolute h-44 w-44 rounded-full border-4"
        />
        <div
          className="animate-rubber-stamp relative flex h-40 w-40 items-center justify-center"
          style={{
            filter: `drop-shadow(0 14px 28px ${preset.bgColor}88)`,
          }}
        >
          <StampSeal
            preset={preset}
            className="h-40 w-40 border-4 border-[#FAF6EC]"
            graphicClassName="h-36 w-36"
          />
          {taskNumber !== undefined && (
            <span className="absolute -right-1 -top-1 border-2 border-[#FAF6EC] bg-[#16192C] px-2 py-0.5 font-mono text-xs font-bold text-[#D4AB50] shadow-md">
              #{taskNumber}
            </span>
          )}
        </div>
        {(studentName || preset.name) && (
          <div className="mt-3 flex flex-col items-center border-2 border-[#C59B42] bg-[#16192C] px-4 py-1.5 text-center shadow-lg">
            {studentName && (
              <span className="text-xs font-bold text-[#FAF6EC]">{studentName}</span>
            )}
            <span
              style={{ color: preset.ringColor }}
              className="font-mono text-[10px] font-bold uppercase tracking-wider"
            >
              {preset.name}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
