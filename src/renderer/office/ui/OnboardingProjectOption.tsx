import { FolderPlus } from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';
import { settingsStore } from '../../shared/settingsStore';
import { closeOnboarding } from './onboardingState';
import { openNewProject } from './rooms/newProjectState';

export function OnboardingProjectOption() {
  const go = () => {
    void settingsStore.set('onboarding.completed', true);
    closeOnboarding();
    openNewProject();
  };
  return (
    <button
      type="button"
      className="secondary onb-way"
      onClick={go}
      data-testid="onboarding-new-project"
    >
      <Icon icon={FolderPlus} />
      Create a new project
    </button>
  );
}
