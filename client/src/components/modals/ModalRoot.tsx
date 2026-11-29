import { useStore, type ModalState } from '../../store/store';
import { ServerSettingsModal } from '../settings/ServerSettings';
import { UserSettingsModal } from '../settings/UserSettings';
import {
  ConfirmModal,
  CreateCategoryModal,
  CreateChannelModal,
  CreateServerModal,
  EditChannelModal,
  InviteModal,
  KeybindsModal,
  Lightbox,
  NewDMModal,
  NicknameModal,
  QuickSwitcher,
} from './Modals';
import { BoostModal, GiftModal, UpsellModal } from './PremiumModals';
import { ProfileModal } from './ProfileModal';

function render(m: ModalState) {
  switch (m.type) {
    case 'createServer':
      return <CreateServerModal />;
    case 'invite':
      return <InviteModal serverId={m.serverId} />;
    case 'serverSettings':
      return <ServerSettingsModal serverId={m.serverId} initialTab={m.tab} />;
    case 'userSettings':
      return <UserSettingsModal initialTab={m.tab} />;
    case 'createChannel':
      return <CreateChannelModal serverId={m.serverId} categoryId={m.categoryId} channelType={m.channelType} />;
    case 'editChannel':
      return <EditChannelModal serverId={m.serverId} channelId={m.channelId} />;
    case 'createCategory':
      return <CreateCategoryModal serverId={m.serverId} />;
    case 'profile':
      return <ProfileModal userId={m.userId} serverId={m.serverId} />;
    case 'confirm':
      return <ConfirmModal {...m} />;
    case 'boost':
      return <BoostModal serverId={m.serverId} />;
    case 'gift':
      return <GiftModal channelId={m.channelId} />;
    case 'newDM':
      return <NewDMModal />;
    case 'quickSwitcher':
      return <QuickSwitcher />;
    case 'lightbox':
      return <Lightbox url={m.url} name={m.name} />;
    case 'nickname':
      return <NicknameModal serverId={m.serverId} />;
    case 'keybinds':
      return <KeybindsModal />;
  }
}

export function ModalRoot() {
  const modals = useStore((s) => s.modals);
  const upsell = useStore((s) => s.upsell);
  return (
    <>
      {modals.map((m, i) => (
        // Include the tab so re-opening settings on a different tab remounts it there.
        <div key={`${m.type}-${i}-${'tab' in m ? m.tab : ''}`}>{render(m)}</div>
      ))}
      {upsell && <UpsellModal />}
    </>
  );
}
