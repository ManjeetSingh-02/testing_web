VITE_API_URL=http://localhost:3000/api
VITE_API_VERSION_ENDPOINT=/v1
VITE_AUTH_ENDPOINT=/auth

```tsx
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, isTextUIPart, type UIMessage } from 'ai';
import { useRealtime, type ClientSubscriptionToken } from 'inngest/react';
import { authClient, signin, signout } from './lib/auth-client';

type Workspace = {
  id: string;
  title: string;
  description?: string | null;
  createdAt: string;
  updatedAt: string;
};

type Source = {
  id: string;
  type: 'PDF' | 'WEBSITE' | 'TEXT';
  title: string;
  status: string;
  createdAt: string;
  updatedAt: string;
};

type SourceDetail = Source & {
  content?: string | null;
  url?: string | null;
};

type Conversation = {
  id: string;
  title: string;
  status: 'GENERATING' | 'READY' | 'ERROR';
  updatedAt: string;
};

type StoredMessage = {
  id: string;
  role: 'USER' | 'ASSISTANT';
  parts: UIMessage['parts'];
};

type ApiResponse<T> = { data?: T; message?: string };

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`http://localhost:3000/api/v1${path}`, {
    credentials: 'include',
    ...options,
  });
  const payload = (await response.json().catch(() => ({}))) as ApiResponse<T>;
  if (!response.ok) throw new Error(payload.message ?? `Request failed (${response.status})`);
  return payload.data as T;
}

function ConversationChat({
  workspaceId,
  conversationId,
  status: conversationStatus,
  onStatusRefresh,
}: {
  workspaceId: string;
  conversationId: string;
  status: Conversation['status'];
  onStatusRefresh: () => Promise<Conversation[]>;
}) {
  const [input, setInput] = useState('');
  const [initialLoading, setInitialLoading] = useState(true);
  const pollTimer = useRef<number | null>(null);
  const [displayStatus, setDisplayStatus] = useState(conversationStatus);
  const [streamedText, setStreamedText] = useState('');
  const processedRealtimeMessages = useRef(new WeakSet<object>());

  useEffect(() => {
    setDisplayStatus(conversationStatus);
  }, [conversationStatus]);

  const realtime = useRealtime({
    channel: `generate-conversation-message:${conversationId}`,
    enabled: Boolean(conversationId),
    topics: ['data', 'status'] as const,
    token: async () => {
      const result = await request<{ token: ClientSubscriptionToken }>(
        `/workspaces/${workspaceId}/conversations/${conversationId}/realtime`
      );
      return result.token;
    },
    bufferInterval: 40,
    historyLimit: 100,
  });

  useEffect(() => {
    for (const message of realtime.messages.delta) {
      if (message.topic !== 'data') continue;
      if (processedRealtimeMessages.current.has(message)) continue;
      processedRealtimeMessages.current.add(message);

      const data = message.data as {
        title?: string;
        message?: { id: string; token: string };
      };

      console.log({ title: data.title, token: data.message?.token });
      if (data.message?.token) {
        setStreamedText(current => current + data.message!.token);
      }
      if (data.title) void onStatusRefresh();
    }
  }, [realtime.messages.delta, onStatusRefresh]);

  useEffect(() => {
    const data = realtime.messages.byTopic.status?.data as
      { status: 'READY' | 'ERROR' } | undefined;

    if (!data) return;

    setDisplayStatus(data.status);
    if (data.status === 'READY') {
      void loadMessages();
      setStreamedText('');
    }
    void onStatusRefresh();
    if (pollTimer.current !== null) {
      window.clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
  }, [realtime.messages.byTopic.status, onStatusRefresh]);

  const { messages, sendMessage, setMessages, status, stop } = useChat({
    messages: [],
    transport: new DefaultChatTransport({
      api: `http://localhost:3000/api/v1/workspaces/${workspaceId}/conversations/${conversationId}`,
      credentials: 'include',
      fetch: async (input, init) => {
        const response = await fetch(input, init);
        if (response.status !== 202) return response;

        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                'data: {"type":"start"}\n\ndata: {"type":"finish","finishReason":"stop"}\n\n'
              )
            );
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      },
      prepareSendMessagesRequest: ({ messages: outgoing }) => ({
        body: { message: outgoing.at(-1) },
      }),
    }),
  });

  const loadMessages = async () => {
    try {
      const stored = await request<StoredMessage[]>(
        `/workspaces/${workspaceId}/conversations/${conversationId}`
      );
      setMessages(
        stored.map(message => ({
          id: message.id,
          role: message.role === 'ASSISTANT' ? 'assistant' : 'user',
          parts: message.parts,
        }))
      );
    } catch (error) {
      setInitialLoading(false);
    } finally {
      setInitialLoading(false);
    }
  };

  useEffect(() => {
    setInitialLoading(true);
    void loadMessages();
    return () => {
      if (pollTimer.current !== null) window.clearInterval(pollTimer.current);
    };
  }, [workspaceId, conversationId]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const text = input.trim();
    if (!text || status === 'submitted' || status === 'streaming') return;

    setInput('');
    await sendMessage({ text });
    setDisplayStatus('GENERATING');
    setStreamedText('');
    await onStatusRefresh();

    if (pollTimer.current !== null) window.clearInterval(pollTimer.current);
    let attempts = 0;
    pollTimer.current = window.setInterval(async () => {
      attempts += 1;
      void loadMessages();
      const refreshed = await onStatusRefresh();
      const activeConversation = refreshed.find(conversation => conversation.id === conversationId);
      if (activeConversation) setDisplayStatus(activeConversation.status);
      if (
        activeConversation &&
        (activeConversation.status === 'READY' || activeConversation.status === 'ERROR')
      ) {
        if (pollTimer.current !== null) window.clearInterval(pollTimer.current);
        pollTimer.current = null;
      }
      if (attempts >= 12) {
        if (pollTimer.current !== null) window.clearInterval(pollTimer.current);
        pollTimer.current = null;
      }
    }, 1000);
  };

  return (
    <section className="mt-[18px] flex min-h-[520px] flex-col rounded-[5px] border border-[#dce4df] bg-white p-[25px] shadow-[0_10px_24px_#17201f05]">
      <div className="mb-[24px] flex items-center justify-between">
        <div className="flex items-center gap-[12px]">
          <span className="rounded-[3px] bg-[#e9f1e8] px-[8px] py-[6px] font-[500_0.69rem_'DM_Mono',monospace] tracking-[0.12em] text-[#245c4e]">
            05
          </span>
          <h3 className="m-0 text-[1.04rem] tracking-[-0.03em]">Conversation chat</h3>
        </div>
        <span
          className={`rounded-[20px] px-[9px] py-[6px] font-[500_0.65rem_'DM_Mono',monospace] ${
            displayStatus === 'GENERATING'
              ? 'bg-[#fff2c7] text-[#7a5a00]'
              : displayStatus === 'READY'
                ? 'bg-[#e6f4df] text-[#28613c]'
                : displayStatus === 'ERROR'
                  ? 'bg-[#f9e3e1] text-[#b64040]'
                  : 'bg-[#edf1ed] text-[#75807c]'
          }`}
        >
          {displayStatus}
        </span>
      </div>

      <div
        className="max-h-[520px] min-h-[360px] flex-1 overflow-auto rounded-[3px] border border-[#dce4df] bg-[#fbfcfa] p-[18px]"
        aria-live="polite"
      >
        {initialLoading ? (
          <p className="text-[0.8rem] text-[#75807c]">Loading messages…</p>
        ) : messages.length === 0 && !(displayStatus === 'GENERATING' && streamedText) ? (
          <p className="text-[0.8rem] text-[#75807c]">
            Start chatting with this workspace conversation.
          </p>
        ) : (
          <>
            {messages.map(message => (
              <div
                className={`mb-[14px] flex max-w-[78%] flex-col ${
                  message.role === 'user' ? 'ml-auto items-end' : ''
                }`}
                key={message.id}
              >
                <span className="mb-[5px] font-mono text-[0.65rem] font-medium text-[#75807c]">
                  {message.role === 'assistant' ? 'Assistant' : 'You'}
                </span>
                <div
                  className={`overflow-wrap-anywhere rounded-[12px_12px_12px_3px] px-[13px] py-[10px] whitespace-pre-wrap ${
                    message.role === 'user'
                      ? 'rounded-[12px_12px_3px_12px] bg-[#245c4e] text-white'
                      : 'bg-[#e9f1e8]'
                  }`}
                >
                  {message.parts
                    .filter(isTextUIPart)
                    .map(part => part.text)
                    .join('') ||
                    ((status === 'submitted' || status === 'streaming') &&
                    message.role === 'assistant'
                      ? '…'
                      : '')}
                </div>
              </div>
            ))}
            {displayStatus === 'GENERATING' && streamedText && (
              <div className="mb-[14px] flex max-w-[78%] flex-col">
                <span className="mb-[5px] font-mono text-[0.65rem] font-medium text-[#75807c]">
                  Assistant
                </span>
                <div className="overflow-wrap-anywhere rounded-[12px_12px_12px_3px] bg-[#e9f1e8] px-[13px] py-[10px] whitespace-pre-wrap">
                  {streamedText}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <form
        className="mt-[14px] grid grid-cols-[minmax(0,1fr)_auto] items-center"
        onSubmit={handleSubmit}
      >
        <input
          className="w-full rounded-l-[3px] border border-[#dce4df] bg-[#fbfcfa] px-[12px] py-[11px] text-[#17201f] outline-none focus:border-[#245c4e] focus:ring-[3px] focus:ring-[#245c4e14]"
          value={input}
          onChange={event => setInput(event.target.value)}
          placeholder="Ask about your workspace sources..."
          aria-label="Chat message"
        />
        {status === 'submitted' || status === 'streaming' ? (
          <button
            className="h-[42px] min-w-[82px] rounded-r-[3px] border-0 bg-[#245c4e] px-[15px] py-[12px] font-semibold text-white hover:bg-[#19483d] disabled:cursor-not-allowed disabled:opacity-50"
            type="button"
            onClick={stop}
          >
            Stop
          </button>
        ) : (
          <button
            className="h-[42px] min-w-[82px] rounded-r-[3px] border-0 bg-[#245c4e] px-[15px] py-[12px] font-semibold text-white hover:bg-[#19483d] disabled:cursor-not-allowed disabled:opacity-50"
            type="submit"
            disabled={!input.trim()}
          >
            Send
          </button>
        )}
      </form>
    </section>
  );
}

function App() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const user = session?.user;
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [sources, setSources] = useState<Source[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConversationId, setSelectedConversationId] = useState('');
  const [selectedSource, setSelectedSource] = useState<SourceDetail | null>(null);
  const [sourceDetailLoading, setSourceDetailLoading] = useState(false);
  const [workspaceTitle, setWorkspaceTitle] = useState('');
  const [workspaceDescription, setWorkspaceDescription] = useState('');
  const [sourceTitle, setSourceTitle] = useState('');
  const [sourceType, setSourceType] = useState<Source['type']>('WEBSITE');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceContent, setSourceContent] = useState('');
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadWorkspaces = async () => {
    const data = await request<Workspace[]>('/workspaces');
    setWorkspaces(data);
    setSelectedId(current =>
      data.some(workspace => workspace.id === current) ? current : (data[0]?.id ?? '')
    );
  };

  const loadSources = async (workspaceId: string) => {
    if (!workspaceId) {
      setSources([]);
      return;
    }
    const s = await request<Source[]>(`/workspaces/${workspaceId}/sources`);
    setSources(s);
  };

  const loadConversations = async (workspaceId: string) => {
    if (!workspaceId) {
      setConversations([]);
      return [];
    }
    const data = await request<Conversation[]>(`/workspaces/${workspaceId}/conversations`);
    setConversations(data);
    return data;
  };

  const openSource = async (sourceId: string) => {
    if (!selectedId) return;
    setSourceDetailLoading(true);
    setMessage(null);
    try {
      setSelectedSource(
        await request<SourceDetail>(`/workspaces/${selectedId}/sources/${sourceId}`)
      );
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not load source.',
      });
    } finally {
      setSourceDetailLoading(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    loadWorkspaces().catch(error => setMessage({ type: 'error', text: error.message }));
  }, [user]);

  useEffect(() => {
    loadSources(selectedId).catch(error => setMessage({ type: 'error', text: error.message }));
    loadConversations(selectedId).catch(error =>
      setMessage({ type: 'error', text: error.message })
    );
    setSelectedConversationId('');
    setSelectedSource(null);
  }, [selectedId]);

  const handleCreateWorkspace = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setMessage(null);
    try {
      await request('/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: workspaceTitle,
          ...(workspaceDescription.trim() ? { description: workspaceDescription } : {}),
        }),
      });
      setWorkspaceTitle('');
      setWorkspaceDescription('');
      await loadWorkspaces();
      setMessage({ type: 'success', text: 'Workspace created.' });
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not create workspace.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleCreateSource = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedId) return;
    setLoading(true);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.append('title', sourceTitle);
      formData.append('type', sourceType);
      if (sourceType === 'WEBSITE') formData.append('url', sourceUrl);
      if (sourceType === 'TEXT') formData.append('content', sourceContent);
      if (sourceType === 'PDF' && sourceFile) formData.append('file', sourceFile);
      await request(`/workspaces/${selectedId}/sources`, { method: 'POST', body: formData });
      setSourceTitle('');
      setSourceUrl('');
      setSourceContent('');
      setSourceFile(null);
      const fileInput = document.getElementById('source-file') as HTMLInputElement | null;
      if (fileInput) fileInput.value = '';
      await loadSources(selectedId);
      setMessage({ type: 'success', text: 'Source created and queued for processing.' });
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not create source.',
      });
    } finally {
      setLoading(false);
    }
  };

  const deleteSource = async (sourceId: string) => {
    if (!selectedId || !window.confirm('Delete this source?')) return;
    try {
      await request(`/workspaces/${selectedId}/sources/${sourceId}`, { method: 'DELETE' });
      await loadSources(selectedId);
      setMessage({ type: 'success', text: 'Source deleted.' });
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not delete source.',
      });
    }
  };

  const createConversation = async () => {
    if (!selectedId) return;
    setLoading(true);
    setMessage(null);
    try {
      const created = await request<{ id: string }>(`/workspaces/${selectedId}/conversations`, {
        method: 'POST',
      });
      await loadConversations(selectedId);
      setSelectedConversationId(created.id);
      setMessage({ type: 'success', text: 'Conversation created.' });
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not create conversation.',
      });
    } finally {
      setLoading(false);
    }
  };

  const deleteConversation = async (conversationId: string) => {
    if (!selectedId || !window.confirm('Delete this conversation?')) return;
    try {
      await request(`/workspaces/${selectedId}/conversations/${conversationId}`, {
        method: 'DELETE',
      });
      await loadConversations(selectedId);
      if (selectedConversationId === conversationId) setSelectedConversationId('');
      setMessage({ type: 'success', text: 'Conversation deleted.' });
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not delete conversation.',
      });
    }
  };

  const deleteAllConversations = async () => {
    if (
      !selectedId ||
      !conversations.length ||
      !window.confirm('Delete all conversations in this workspace?')
    )
      return;
    try {
      await request(`/workspaces/${selectedId}/conversations`, { method: 'DELETE' });
      await loadConversations(selectedId);
      setSelectedConversationId('');
      setMessage({ type: 'success', text: 'All conversations deleted.' });
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not delete conversations.',
      });
    }
  };

  const deleteWorkspace = async (workspaceId: string) => {
    if (!window.confirm('Delete this workspace and all its sources?')) return;
    try {
      await request(`/workspaces/${workspaceId}`, { method: 'DELETE' });
      await loadWorkspaces();
      setMessage({ type: 'success', text: 'Workspace deleted.' });
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not delete workspace.',
      });
    }
  };

  if (sessionPending)
    return (
      <div className="grid min-h-screen place-items-center bg-[#f5f7f3] font-['DM_Sans',system-ui,sans-serif]">
        Checking your session…
      </div>
    );
  if (!user) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f5f7f3] font-['DM_Sans',system-ui,sans-serif]">
        <div className="w-[min(420px,90vw)] border border-[#dce4df] bg-white p-[42px] text-center">
          <span className="font-mono text-[0.69rem] font-medium tracking-[0.12em] text-[#245c4e]">
            KNOWLEDGE BOOK
          </span>
          <h1 className="mt-[12px] mb-[8px] text-[#17201f]">Source Lab</h1>
          <p className="mt-0 mb-[28px] text-[0.9rem] text-[#75807c]">
            Sign in to test workspaces, source ingestion, and processing.
          </p>
          <button
            className="flex w-full items-center justify-between rounded-[3px] border-0 bg-[#245c4e] px-[15px] py-[12px] text-left font-semibold text-white hover:bg-[#19483d]"
            onClick={() => signin()}
          >
            Login with Google
          </button>
        </div>
      </main>
    );
  }

  const selectedWorkspace = workspaces.find(workspace => workspace.id === selectedId);

  return (
    <div className="min-h-screen bg-[#f5f7f3] font-['DM_Sans',system-ui,sans-serif] text-[#17201f]">
      <header className="flex items-start justify-between border-b border-[#dce4df] bg-white px-[max(5vw,32px)] pt-[34px] pb-[25px] max-[700px]:block">
        <div>
          <span className="font-mono text-[0.69rem] font-medium tracking-[0.12em] text-[#245c4e]">
            KNOWLEDGE BOOK / TEST CONSOLE
          </span>
          <h1 className="mt-[4px] mb-0 text-[clamp(2rem,4vw,3.8rem)] font-semibold tracking-[-0.08em] text-[#17201f]">
            Source Lab
          </h1>
        </div>
        <div className="flex items-center gap-[18px] text-[0.82rem] text-[#75807c] max-[700px]:mt-[18px] max-[700px]:justify-between">
          <span>{user.name || user.email}</span>
          <button
            className="border-0 bg-transparent px-0 py-[8px] font-semibold text-[#245c4e]"
            onClick={() => signout()}
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-[max(5vw,32px)] pt-[55px] pb-[80px] max-[700px]:pt-[35px]">
        <div className="mb-[28px] flex items-end justify-between max-[700px]:block">
          <div>
            <p className="font-mono text-[0.69rem] font-medium tracking-[0.12em] text-[#245c4e]">
              END-TO-END CHECK
            </p>
            <h2 className="mt-[6px] mb-0 text-[clamp(1.5rem,3vw,2.4rem)] tracking-[-0.06em] text-[#17201f]">
              Build a workspace, then feed it sources.
            </h2>
          </div>
          <span className="rounded-[20px] bg-[#c8f169] px-[13px] py-[8px] font-mono text-[0.7rem] font-medium text-[#245c4e] max-[700px]:mt-[18px] max-[700px]:inline-block">
            <i className="mr-[7px] inline-block h-[6px] w-[6px] rounded-full bg-[#245c4e]" /> API
            connected
          </span>
        </div>

        {message && (
          <div
            className={`mb-[20px] rounded-[3px] px-[15px] py-[12px] text-[0.8rem] ${
              message.type === 'success'
                ? 'bg-[#e6f4df] text-[#28613c]'
                : 'bg-[#f9e3e1] text-[#b64040]'
            }`}
          >
            {message.text}
          </div>
        )}

        <section className="grid grid-cols-2 gap-[18px] max-[700px]:grid-cols-1">
          <div className="rounded-[5px] border border-[#dce4df] bg-white p-[25px] shadow-[0_10px_24px_#17201f05]">
            <div className="mb-[24px] flex items-center justify-between">
              <div className="flex items-center gap-[12px]">
                <span className="rounded-[3px] bg-[#e9f1e8] px-[8px] py-[6px] font-mono text-[0.69rem] font-medium tracking-[0.12em] text-[#245c4e]">
                  01
                </span>
                <h3 className="m-0 text-[1.04rem] tracking-[-0.03em]">Create workspace</h3>
              </div>
              <span className="font-mono text-[0.7rem] text-[#75807c]">
                {workspaces.length} total
              </span>
            </div>
            <form
              className="grid gap-[16px]"
              onSubmit={handleCreateWorkspace}
            >
              <label className="grid gap-[7px] text-[0.77rem] font-semibold text-[#245c4e]">
                Workspace title
                <input
                  className="w-full rounded-[3px] border border-[#dce4df] bg-[#fbfcfa] px-[12px] py-[11px] text-[#17201f] outline-none focus:border-[#245c4e] focus:ring-[3px] focus:ring-[#245c4e14]"
                  required
                  minLength={5}
                  maxLength={50}
                  value={workspaceTitle}
                  onChange={event => setWorkspaceTitle(event.target.value)}
                  placeholder="My research space"
                />
              </label>
              <label className="grid gap-[7px] text-[0.77rem] font-semibold text-[#245c4e]">
                Description{' '}
                <span className="font-mono text-[0.7rem] font-normal text-[#75807c]">optional</span>
                <textarea
                  className="min-h-[90px] w-full resize-y rounded-[3px] border border-[#dce4df] bg-[#fbfcfa] px-[12px] py-[11px] text-[#17201f] outline-none focus:border-[#245c4e] focus:ring-[3px] focus:ring-[#245c4e14]"
                  minLength={10}
                  maxLength={300}
                  value={workspaceDescription}
                  onChange={event => setWorkspaceDescription(event.target.value)}
                  placeholder="What are you learning?"
                />
              </label>
              <button
                className="flex items-center justify-between rounded-[3px] border-0 bg-[#245c4e] px-[15px] py-[12px] text-left font-semibold text-white hover:bg-[#19483d] disabled:cursor-not-allowed disabled:opacity-50"
                disabled={loading}
              >
                Create workspace <span>→</span>
              </button>
            </form>
          </div>

          <div className="max-h-[350px] overflow-auto rounded-[5px] border border-[#dce4df] bg-white p-[25px] shadow-[0_10px_24px_#17201f05]">
            <div className="mb-[24px] flex items-center justify-between">
              <div className="flex items-center gap-[12px]">
                <span className="rounded-[3px] bg-[#e9f1e8] px-[8px] py-[6px] font-mono text-[0.69rem] font-medium tracking-[0.12em] text-[#245c4e]">
                  02
                </span>
                <h3 className="m-0 text-[1.04rem] tracking-[-0.03em]">Your workspaces</h3>
              </div>
            </div>
            {workspaces.length === 0 ? (
              <p className="text-[0.8rem] text-[#75807c]">
                Create your first workspace to get started.
              </p>
            ) : (
              workspaces.map(workspace => (
                <div
                  className={`flex items-center gap-[10px] border-t border-[#dce4df] py-[13px] ${
                    workspace.id === selectedId ? '-mx-[10px] bg-[#f0f7e9] px-[10px]' : ''
                  }`}
                  key={workspace.id}
                >
                  <button
                    className="flex grid flex-1 gap-[3px] border-0 bg-transparent text-left text-[#17201f]"
                    onClick={() => setSelectedId(workspace.id)}
                  >
                    <strong>{workspace.title}</strong>
                    <small className="overflow-hidden text-[0.72rem] text-ellipsis whitespace-nowrap text-[#75807c]">
                      {workspace.description || 'No description'}
                    </small>
                  </button>
                  <button
                    className="border-0 bg-transparent text-[1.3rem] leading-none text-[#aab5ae] hover:text-[#b64040]"
                    onClick={() => deleteWorkspace(workspace.id)}
                    aria-label={`Delete ${workspace.title}`}
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="mt-[58px]">
          <div className="mb-[28px] flex items-end justify-between max-[700px]:block">
            <div>
              <p className="font-mono text-[0.69rem] font-medium tracking-[0.12em] text-[#245c4e]">
                SOURCE INGESTION
              </p>
              <h2 className="mt-[6px] mb-0 text-[clamp(1.5rem,3vw,2.4rem)] tracking-[-0.06em] text-[#17201f]">
                {selectedWorkspace ? selectedWorkspace.title : 'Select a workspace'}
              </h2>
            </div>
            {selectedWorkspace && (
              <span className="font-mono text-[0.7rem] text-[#75807c]">
                {sources.length} sources
              </span>
            )}
          </div>
          <div className="grid grid-cols-[0.9fr_1.1fr] gap-[18px] max-[700px]:grid-cols-1">
            <div className="rounded-[5px] border border-[#dce4df] bg-white p-[25px] shadow-[0_10px_24px_#17201f05]">
              <form
                className="grid gap-[16px]"
                onSubmit={handleCreateSource}
              >
                <label className="grid gap-[7px] text-[0.77rem] font-semibold text-[#245c4e]">
                  Source title
                  <input
                    className="w-full rounded-[3px] border border-[#dce4df] bg-[#fbfcfa] px-[12px] py-[11px] text-[#17201f] outline-none focus:border-[#245c4e] focus:ring-[3px] focus:ring-[#245c4e14]"
                    required
                    maxLength={50}
                    value={sourceTitle}
                    onChange={event => setSourceTitle(event.target.value)}
                    placeholder="Give this source a name"
                  />
                </label>
                <label className="grid gap-[7px] text-[0.77rem] font-semibold text-[#245c4e]">
                  Source type
                  <select
                    className="w-full rounded-[3px] border border-[#dce4df] bg-[#fbfcfa] px-[12px] py-[11px] text-[#17201f] outline-none focus:border-[#245c4e] focus:ring-[3px] focus:ring-[#245c4e14]"
                    value={sourceType}
                    onChange={event => setSourceType(event.target.value as Source['type'])}
                  >
                    <option value="WEBSITE">Website URL</option>
                    <option value="TEXT">Plain text</option>
                    <option value="PDF">PDF file</option>
                  </select>
                </label>
                {sourceType === 'WEBSITE' && (
                  <label className="grid gap-[7px] text-[0.77rem] font-semibold text-[#245c4e]">
                    Website URL
                    <input
                      className="w-full rounded-[3px] border border-[#dce4df] bg-[#fbfcfa] px-[12px] py-[11px] text-[#17201f] outline-none focus:border-[#245c4e] focus:ring-[3px] focus:ring-[#245c4e14]"
                      required
                      type="url"
                      value={sourceUrl}
                      onChange={event => setSourceUrl(event.target.value)}
                      placeholder="https://example.com/article"
                    />
                  </label>
                )}
                {sourceType === 'TEXT' && (
                  <label className="grid gap-[7px] text-[0.77rem] font-semibold text-[#245c4e]">
                    Content
                    <textarea
                      className="min-h-[90px] w-full resize-y rounded-[3px] border border-[#dce4df] bg-[#fbfcfa] px-[12px] py-[11px] text-[#17201f] outline-none focus:border-[#245c4e] focus:ring-[3px] focus:ring-[#245c4e14]"
                      required
                      value={sourceContent}
                      onChange={event => setSourceContent(event.target.value)}
                      placeholder="Paste text to index..."
                    />
                  </label>
                )}
                {sourceType === 'PDF' && (
                  <label className="grid gap-[7px] text-[0.77rem] font-semibold text-[#245c4e]">
                    PDF file
                    <input
                      className="w-full rounded-[3px] border border-[#dce4df] bg-[#fbfcfa] px-[12px] py-[11px] text-[#17201f] outline-none focus:border-[#245c4e] focus:ring-[3px] focus:ring-[#245c4e14]"
                      required
                      id="source-file"
                      type="file"
                      accept="application/pdf"
                      onChange={event => setSourceFile(event.target.files?.[0] ?? null)}
                    />
                  </label>
                )}
                <button
                  className="flex items-center justify-between rounded-[3px] border-0 bg-[#245c4e] px-[15px] py-[12px] text-left font-semibold text-white hover:bg-[#19483d] disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={loading || !selectedId}
                >
                  {loading ? 'Sending…' : 'Create source'} <span>→</span>
                </button>
                {!selectedId && (
                  <p className="text-[0.8rem] text-[#75807c]">
                    Create or select a workspace first.
                  </p>
                )}
              </form>
            </div>
            <div className="min-h-[300px] rounded-[5px] border border-[#dce4df] bg-white p-[25px] shadow-[0_10px_24px_#17201f05]">
              <div className="mb-[24px] flex items-center justify-between">
                <div className="flex items-center gap-[12px]">
                  <span className="rounded-[3px] bg-[#e9f1e8] px-[8px] py-[6px] font-mono text-[0.69rem] font-medium tracking-[0.12em] text-[#245c4e]">
                    03
                  </span>
                  <h3 className="m-0 text-[1.04rem] tracking-[-0.03em]">Created sources</h3>
                </div>
              </div>
              {sources.length === 0 ? (
                <p className="text-[0.8rem] text-[#75807c]">
                  Sources created in this workspace will appear here.
                </p>
              ) : (
                sources.map(source => (
                  <div
                    className="flex items-center gap-[10px] border-t border-[#dce4df] py-[13px]"
                    key={source.id}
                  >
                    <button
                      className="flex min-w-0 flex-1 items-center gap-[10px] border-0 bg-transparent p-0 text-left text-[#17201f] disabled:cursor-wait disabled:opacity-65"
                      onClick={() => openSource(source.id)}
                      disabled={sourceDetailLoading}
                    >
                      <div
                        className={`grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full font-semibold ${
                          source.type === 'PDF'
                            ? 'bg-[#f8e9df] text-[#aa653d]'
                            : source.type === 'TEXT'
                              ? 'bg-[#e9e9f5] text-[#54549a]'
                              : 'bg-[#e8f1e8] text-[#245c4e]'
                        }`}
                      >
                        {source.type === 'WEBSITE' ? '↗' : source.type === 'PDF' ? '▤' : '≡'}
                      </div>
                      <div className="grid min-w-0 flex-1 gap-[2px]">
                        <strong className="overflow-hidden text-ellipsis whitespace-nowrap">
                          {source.title}
                        </strong>
                        <small className="overflow-hidden text-[0.72rem] text-ellipsis whitespace-nowrap text-[#75807c]">
                          {source.type} · {source.status}
                        </small>
                      </div>
                    </button>
                    <button
                      className="border-0 bg-transparent text-[1.3rem] leading-none text-[#aab5ae] hover:text-[#b64040]"
                      onClick={() => deleteSource(source.id)}
                      aria-label={`Delete ${source.title}`}
                    >
                      ×
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {selectedSource && (
          <section className="mt-[20px] rounded-[5px] border border-[#dce4df] bg-white p-[25px] shadow-[0_10px_24px_#17201f05]">
            <div className="mb-[20px] flex items-start justify-between">
              <div>
                <p className="font-mono text-[0.69rem] font-medium tracking-[0.12em] text-[#245c4e]">
                  SOURCE DETAIL
                </p>
                <h2 className="mt-[6px] mb-[6px] text-[clamp(1.5rem,3vw,2.4rem)] tracking-[-0.06em] text-[#17201f]">
                  {selectedSource.title}
                </h2>
                <span className="font-mono text-[0.7rem] text-[#75807c]">
                  {selectedSource.type} · {selectedSource.status}
                </span>
              </div>
              <button
                className="border-0 bg-transparent px-0 py-[8px] font-semibold text-[#245c4e]"
                onClick={() => setSelectedSource(null)}
              >
                Close ×
              </button>
            </div>
            {selectedSource.type === 'PDF' && selectedSource.url ? (
              <iframe
                className="min-h-[720px] w-full rounded-[3px] border border-[#dce4df] bg-[#eef1ed]"
                src={selectedSource.url}
                title={selectedSource.title}
              />
            ) : (
              <div className="rounded-[3px] border border-[#dce4df] bg-[#fbfcfa] p-[18px]">
                {selectedSource.type === 'WEBSITE' && selectedSource.url && (
                  <a
                    className="text-[0.82rem] break-all text-[#245c4e]"
                    href={selectedSource.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {selectedSource.url}
                  </a>
                )}
                <pre className="overflow-wrap-anywhere mt-[18px] mb-0 font-['DM_Sans',sans-serif] text-[0.85rem] leading-[1.6] whitespace-pre-wrap text-[#17201f]">
                  {selectedSource.content?.trim() ||
                    'Content is not available yet. The source may still be processing.'}
                </pre>
              </div>
            )}
          </section>
        )}

        <section className="mt-[58px]">
          <div className="mb-[28px] flex items-end justify-between max-[700px]:block">
            <div>
              <p className="font-mono text-[0.69rem] font-medium tracking-[0.12em] text-[#245c4e]">
                CONVERSATION API
              </p>
              <h2 className="mt-[6px] mb-0 text-[clamp(1.5rem,3vw,2.4rem)] tracking-[-0.06em] text-[#17201f]">
                {selectedWorkspace ? selectedWorkspace.title : 'Select a workspace'}
              </h2>
            </div>
            {selectedWorkspace && (
              <span className="font-mono text-[0.7rem] text-[#75807c]">
                {conversations.length} conversations
              </span>
            )}
          </div>
          <div className="max-w-[760px] rounded-[5px] border border-[#dce4df] bg-white p-[25px] shadow-[0_10px_24px_#17201f05]">
            <div className="mb-[24px] flex items-center justify-between">
              <div className="flex items-center gap-[12px]">
                <span className="rounded-[3px] bg-[#e9f1e8] px-[8px] py-[6px] font-mono text-[0.69rem] font-medium tracking-[0.12em] text-[#245c4e]">
                  04
                </span>
                <h3 className="m-0 text-[1.04rem] tracking-[-0.03em]">Conversation endpoints</h3>
              </div>
              <button
                className="border-0 bg-transparent px-0 py-[8px] font-semibold text-[#245c4e]"
                onClick={deleteAllConversations}
                disabled={!selectedId || !conversations.length}
              >
                Delete all
              </button>
            </div>
            <button
              className="flex w-full items-center justify-between rounded-[3px] border-0 bg-[#245c4e] px-[15px] py-[12px] text-left font-semibold text-white hover:bg-[#19483d] disabled:cursor-not-allowed disabled:opacity-50"
              onClick={createConversation}
              disabled={loading || !selectedId}
            >
              {loading ? 'Sending…' : 'Create conversation'} <span>→</span>
            </button>
            {!selectedId && (
              <p className="text-[0.8rem] text-[#75807c]">Create or select a workspace first.</p>
            )}
            <div className="mt-[18px]">
              {conversations.length === 0 ? (
                <p className="text-[0.8rem] text-[#75807c]">
                  Conversations created in this workspace will appear here.
                </p>
              ) : (
                conversations.map(conversation => (
                  <div
                    className={`flex items-center gap-[10px] border-t border-[#dce4df] py-[13px] ${
                      selectedConversationId === conversation.id
                        ? '-mx-[10px] bg-[#f0f7e9] px-[10px]'
                        : ''
                    }`}
                    key={conversation.id}
                  >
                    <button
                      className="min-w-0 flex-1 border-0 bg-transparent p-0 text-left text-[#17201f]"
                      onClick={() => setSelectedConversationId(conversation.id)}
                      aria-pressed={selectedConversationId === conversation.id}
                    >
                      <div className="grid min-w-0 flex-1 gap-[3px]">
                        <strong className="overflow-hidden text-ellipsis whitespace-nowrap">
                          {conversation.title}
                        </strong>
                        <small className="overflow-hidden font-mono text-[0.7rem] font-normal text-ellipsis whitespace-nowrap text-[#75807c]">
                          {conversation.id} ·{' '}
                          <span
                            className={`font-semibold ${
                              conversation.status === 'GENERATING'
                                ? 'text-[#7a5a00]'
                                : conversation.status === 'READY'
                                  ? 'text-[#28613c]'
                                  : 'text-[#b64040]'
                            }`}
                          >
                            {conversation.status}
                          </span>
                        </small>
                      </div>
                    </button>
                    <button
                      className="border-0 bg-transparent text-[1.3rem] leading-none text-[#aab5ae] hover:text-[#b64040]"
                      onClick={() => deleteConversation(conversation.id)}
                      aria-label={`Delete ${conversation.title}`}
                    >
                      ×
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {selectedConversationId && selectedId && (
          <ConversationChat
            key={selectedConversationId}
            workspaceId={selectedId}
            conversationId={selectedConversationId}
            status={
              conversations.find(conversation => conversation.id === selectedConversationId)
                ?.status ?? 'READY'
            }
            onStatusRefresh={() => loadConversations(selectedId)}
          />
        )}
      </main>
    </div>
  );
}

export default App;
```