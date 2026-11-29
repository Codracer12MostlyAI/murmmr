import { Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import type { Server } from '../lib/types';
import { initials } from '../lib/utils';
import { Button, LogoMark, Spinner } from '../components/ui';
import { GiftEmbed } from '../components/MessageItem';
import { useStore } from '../store/store';

interface InvitePreview {
  code: string;
  server: { id: string; name: string; iconUrl: string | null };
  memberCount: number;
  alreadyMember: boolean;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full items-center justify-center bg-rail p-4">
      <div className="w-full max-w-md animate-pop rounded-2xl bg-chat p-8 text-center shadow-float">{children}</div>
    </div>
  );
}

export function InvitePage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [preview, setPreview] = useState<InvitePreview | null | false>(null);
  const [busy, setBusy] = useState(false);
  const { upsertServer, handleError } = useStore.getState();

  useEffect(() => {
    api<InvitePreview>(`/invites/${code}`).then(setPreview, () => setPreview(false));
  }, [code]);

  const accept = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const server = await api<Server>(`/invites/${code}`, { method: 'POST' });
      upsertServer(server);
      navigate(`/channels/${server.id}`, { replace: true });
    } catch (err) {
      handleError(err);
      setBusy(false);
    }
  };

  if (preview === null)
    return (
      <Shell>
        <Spinner className="mx-auto h-8 w-8" />
      </Shell>
    );
  if (!preview)
    return (
      <Shell>
        <LogoMark size={56} className="mx-auto" />
        <h1 className="mt-4 text-2xl font-bold">Invite invalid</h1>
        <p className="mt-2 text-muted">This invite may be expired, or you might not have permission to join.</p>
        <Button className="mt-6 w-full" onClick={() => navigate('/channels/@me')}>
          Continue to Murmur
        </Button>
      </Shell>
    );
  return (
    <Shell>
      <div className="mx-auto flex h-20 w-20 items-center justify-center overflow-hidden rounded-3xl bg-brand text-2xl font-bold text-brand-contrast">
        {preview.server.iconUrl ? <img src={preview.server.iconUrl} alt="" className="h-full w-full object-cover" /> : initials(preview.server.name)}
      </div>
      <p className="mt-4 text-sm text-muted">You've been invited to join</p>
      <h1 className="mt-1 text-2xl font-extrabold">{preview.server.name}</h1>
      <p className="mt-2 flex items-center justify-center gap-1.5 text-sm text-muted">
        <Users size={14} /> {preview.memberCount} member{preview.memberCount === 1 ? '' : 's'}
      </p>
      <Button className="mt-6 h-11 w-full" loading={busy} onClick={preview.alreadyMember ? () => navigate(`/channels/${preview.server.id}`) : accept}>
        {preview.alreadyMember ? 'Go to server' : 'Accept Invite'}
      </Button>
    </Shell>
  );
}

export function GiftPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  return (
    <Shell>
      <h1 className="mb-4 text-2xl font-extrabold">You've got a gift</h1>
      <div className="flex justify-center text-left">{code && <GiftEmbed code={code} />}</div>
      <Button variant="secondary" className="mt-6 w-full" onClick={() => navigate('/channels/@me')}>
        Continue to Murmur
      </Button>
    </Shell>
  );
}
