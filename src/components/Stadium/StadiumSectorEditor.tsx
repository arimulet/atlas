"use client";

import { useState, useEffect, useRef } from "react";
import type { StadiumStand, StandLocation, StandType } from "@/domain/stadium/types";
import {
  MAX_STAND_CAPACITY,
  STAND_LOCATION_INFO,
  STAND_TYPE_LABELS,
  clampStandCapacity
} from "@/domain/stadium/types";
import { X, Layers, Users } from "lucide-react";

interface StadiumSectorEditorProps {
  stand: StadiumStand;
  isOpen: boolean;
  onClose: () => void;
  onUpdate: (location: StandLocation, updates: Partial<StadiumStand>) => void;
}

export function StadiumSectorEditor({
  stand,
  isOpen,
  onClose,
  onUpdate
}: StadiumSectorEditorProps) {
  // Local draft state: changes are only committed when clicking "Listo"
  const [draft, setDraft] = useState<StadiumStand>({ ...stand });

  useEffect(() => {
    setDraft({ ...stand });
  }, [stand]);

  const closeButtonRef = useRef<HTMLButtonElement>(null);

  // Move focus into the dialog and give it back to the sector cell on close.
  useEffect(() => {
    const previousFocus = document.activeElement;
    closeButtonRef.current?.focus();
    return () => {
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const info = STAND_LOCATION_INFO[stand.location];

  const handleCapacityStep = (delta: number) => {
    setDraft((prev) => ({
      ...prev,
      size: clampStandCapacity(prev.size + delta)
    }));
  };

  const handleCapacityInput = (valueStr: string) => {
    const parsed = parseInt(valueStr, 10);
    const newSize = clampStandCapacity(parsed);
    setDraft((prev) => ({ ...prev, size: newSize }));
  };

  const handleTypeChange = (type: StandType) => {
    setDraft((prev) => ({ ...prev, type }));
  };

  const handleRoofToggle = () => {
    setDraft((prev) => ({ ...prev, roof: !prev.roof }));
  };

  const handleApply = () => {
    onUpdate(stand.location, {
      size: draft.size,
      type: draft.type,
      roof: draft.roof
    });
    onClose();
  };

  const standTypes: StandType[] = [1, 2, 3];

  return (
    <div className="atlas-sector-editor-overlay" onClick={onClose}>
      <div
        className="atlas-sector-editor"
        role="dialog"
        aria-modal="true"
        aria-labelledby="atlas-sector-editor-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Editor Header */}
        <div className="atlas-sector-editor__header">
          <div className="atlas-sector-editor__title">
            <span className="atlas-sector-editor__code">{info.code}</span>
            <div>
              <h3 id="atlas-sector-editor-title">{info.label}</h3>
              <p>Customize capacity, stand type, and roof</p>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            className="atlas-sector-editor__close"
            onClick={onClose}
            aria-label="Close editor without saving"
            title="Cancel"
          >
            <X size={20} />
          </button>
        </div>

        {/* Editor Body */}
        <div className="atlas-sector-editor__body">
          {/* 1. Capacity */}
          <div className="atlas-sector-editor__group">
            <label className="atlas-sector-editor__label">
              <Users size={16} />
              <span>Spectator Capacity</span>
            </label>

            <div className="atlas-sector-editor__stepper">
              <button
                type="button"
                className="step-btn"
                onClick={() => handleCapacityStep(-1000)}
                title="Subtract 1,000 seats"
              >
                -1,000
              </button>
              <button
                type="button"
                className="step-btn"
                onClick={() => handleCapacityStep(-500)}
                title="Subtract 500 seats"
              >
                -500
              </button>

              <div className="input-wrap">
                <input
                  type="number"
                  min={0}
                  max={MAX_STAND_CAPACITY}
                  step={100}
                  value={draft.size}
                  onChange={(e) => handleCapacityInput(e.target.value)}
                  className="capacity-input"
                />
                <span className="unit-label">seats</span>
              </div>

              <button
                type="button"
                className="step-btn"
                onClick={() => handleCapacityStep(500)}
                title="Add 500 seats"
              >
                +500
              </button>
              <button
                type="button"
                className="step-btn"
                onClick={() => handleCapacityStep(1000)}
                title="Add 1,000 seats"
              >
                +1,000
              </button>
            </div>

            {/* Quick adjust slider */}
            <input
              type="range"
              min={0}
              max={MAX_STAND_CAPACITY}
              step={100}
              value={draft.size}
              onChange={(e) => handleCapacityInput(e.target.value)}
              className="capacity-slider"
            />
          </div>

          {/* 2. Stand Type */}
          <div className="atlas-sector-editor__group">
            <label className="atlas-sector-editor__label">
              <span>Stand / Seat Type</span>
            </label>

            <div className="atlas-sector-editor__type-pills">
              {standTypes.map((type) => {
                const isActive = draft.type === type;
                return (
                  <button
                    key={type}
                    type="button"
                    className={`type-pill ${isActive ? "type-pill--active" : ""}`}
                    onClick={() => handleTypeChange(type)}
                  >
                    <span className="pill-dot" data-type={type} />
                    <span>{STAND_TYPE_LABELS[type]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Roof */}
          <div className="atlas-sector-editor__group">
            <label className="atlas-sector-editor__label">
              <Layers size={16} />
              <span>Roof / Canopy</span>
            </label>

            <label className="atlas-sector-editor__checkbox-card">
              <input
                type="checkbox"
                checked={draft.roof}
                onChange={handleRoofToggle}
              />
              <div className="checkbox-info">
                <strong>Covered stand with roof</strong>
                <span>Installs a cantilevered roof structure with metal pillars</span>
              </div>
            </label>
          </div>
        </div>

        {/* Editor Footer */}
        <div className="atlas-sector-editor__footer">
          <button
            type="button"
            className="atlas-sector-editor__cancel-btn"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="atlas-sector-editor__done-btn"
            onClick={handleApply}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
