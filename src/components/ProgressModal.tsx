import React from 'react';
import { CheckCircle2, Flame, Lock, Play, X } from 'lucide-react';
import { getSentenceMeaning, getTrackText, getUiText } from '../engine/dataLoader';
import type {
  Curriculum,
  LanguagePack,
  LearnerProfile,
  ProgressState,
} from '../engine/types';
import { ReviewBadge } from './ReviewBadge';

interface ProgressModalProps {
  open: boolean;
  onClose: () => void;
  profile: LearnerProfile | null;
  progress: ProgressState;
  curriculum: Curriculum;
  langPack: LanguagePack;
  showReviewBadge: boolean;
  onJumpToActivity: (activityId: string) => void;
}

export const ProgressModal: React.FC<ProgressModalProps> = ({
  open,
  onClose,
  profile,
  progress,
  curriculum,
  langPack,
  showReviewBadge,
  onJumpToActivity,
}) => {
  if (!open) return null;

  const totalSentences = curriculum.levels.reduce(
    (sum, lvl) => sum + lvl.units.reduce((uSum, u) => uSum + u.activities.length, 0),
    0
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#23304A]/45 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Learning Progress"
    >
      <div className="w-full max-w-xl max-h-[85vh] bg-[#FFF7E8] border-2 border-[#23304A] rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 bg-white border-b border-[#23304A]/15 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#23304A]">
              {profile?.name ? `${profile.name}'s Progress` : 'Learning Progress'}
            </h2>
            <div className="mt-0.5 flex items-center gap-3 text-xs font-semibold text-[#23304A]/70 tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Flame className="w-3.5 h-3.5 text-[#E8574A]" />
                {progress.streakCount} {getUiText(langPack, 'streak_label').text}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {progress.completedActivityIds.length} / {totalSentences} sentences
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close progress"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-[#FFF7E8] text-[#23304A] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {curriculum.levels.map((lvl) => {
            const isUnlocked = lvl.order <= progress.unlockedLevelOrder;
            const titleEntry = getUiText(langPack, lvl.titleKey, `Level ${lvl.order}`);
            return (
              <div
                key={lvl.id}
                className={`rounded-2xl border p-4 space-y-3 ${
                  isUnlocked
                    ? 'bg-white border-[#23304A]/15'
                    : 'bg-[#F5ECD8]/50 border-[#23304A]/10 opacity-75'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-devanagari text-base font-bold text-[#23304A]">
                    {titleEntry.text}
                    <ReviewBadge
                      status={titleEntry.review_status}
                      enabled={showReviewBadge}
                      label={getUiText(langPack, 'unreviewed_badge').text}
                    />
                  </h3>
                  {!isUnlocked && <Lock className="w-4 h-4 text-[#23304A]/50 shrink-0" />}
                </div>

                {lvl.units.map((unit) => {
                  const unitTitle = getUiText(langPack, unit.titleKey, unit.id);
                  return (
                    <div key={unit.id} className="pt-2 border-t border-[#23304A]/10 space-y-2">
                      <p className="font-devanagari text-xs font-bold text-[#23304A]/75">
                        {unitTitle.text}
                        <ReviewBadge
                          status={unitTitle.review_status}
                          enabled={showReviewBadge}
                          label={getUiText(langPack, 'unreviewed_badge').text}
                        />
                      </p>

                      <div className="space-y-1.5">
                        {unit.activities.map((act) => {
                          const done = progress.completedActivityIds.includes(act.id);
                          const isCurrent = progress.currentActivityId === act.id;
                          const meaning = getSentenceMeaning(langPack, act.sentenceId);
                          return (
                            <div
                              key={act.id}
                              className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs ${
                                isCurrent ? 'bg-[#BFEBD9]/45' : 'bg-[#FFF7E8]/60'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-[#23304A] flex items-center gap-1.5">
                                  {done && (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-[#2BB39A] shrink-0" />
                                  )}
                                  <span className="truncate">{act.targetText}</span>
                                </div>
                                {meaning.text && (
                                  <div className="font-devanagari text-[#23304A]/75 mt-0.5">
                                    {meaning.text}
                                    <ReviewBadge
                                      status={meaning.review_status}
                                      enabled={showReviewBadge}
                                      label={getUiText(langPack, 'unreviewed_badge').text}
                                    />
                                  </div>
                                )}
                              </div>

                              {isUnlocked && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onJumpToActivity(act.id);
                                    onClose();
                                  }}
                                  aria-label={`Practice ${act.targetText}`}
                                  className="min-h-[36px] min-w-[36px] px-2.5 rounded-lg bg-white border border-[#23304A]/15 text-[#23304A] hover:bg-[#2BB39A] hover:text-white transition-colors inline-flex items-center justify-center cursor-pointer shrink-0"
                                >
                                  <Play className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}

          {/* Upcoming Tracks Preview */}
          <div className="rounded-2xl bg-white border border-[#23304A]/15 p-4 space-y-2">
            <h3 className="text-sm font-bold text-[#23304A]">
              {getUiText(langPack, 'coming_soon').text}
            </h3>
            <div className="space-y-1.5">
              {curriculum.tracks
                .filter((t) => !t.active)
                .map((track) => {
                  const titleEntry = getTrackText(langPack, track.titleKey);
                  return (
                    <div
                      key={track.id}
                      className="text-xs font-devanagari text-[#23304A]/80 flex items-center justify-between gap-2"
                    >
                      <span>
                        {titleEntry.text}
                        <ReviewBadge
                          status={titleEntry.review_status}
                          enabled={showReviewBadge}
                          label={getUiText(langPack, 'unreviewed_badge').text}
                        />
                      </span>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
