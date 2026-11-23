import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, isTextUIPart, type UIMessage } from 'ai';
import { useRealtime, type ClientSubscriptionToken } from 'inngest/react';
import './App.css';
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
    <section className="chat-panel panel">
      <div className="panel-heading">
        <div>
          <span className="step">05</span>
          <h3>Conversation chat</h3>
        </div>
        <span className={`generation-status ${displayStatus.toLowerCase()}`}>{displayStatus}</span>
      </div>

      <div
        className="chat-messages"
        aria-live="polite"
      >
        {initialLoading ? (
          <p className="empty">Loading messages…</p>
        ) : messages.length === 0 && !(displayStatus === 'GENERATING' && streamedText) ? (
          <p className="empty">Start chatting with this workspace conversation.</p>
        ) : (
          <>
            {messages.map(message => (
              <div
                className={`chat-message ${message.role}`}
                key={message.id}
              >
                <span className="chat-role">
                  {message.role === 'assistant' ? 'Assistant' : 'You'}
                </span>
                <div className="chat-bubble">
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
              <div className="chat-message assistant">
                <span className="chat-role">Assistant</span>
                <div className="chat-bubble">{streamedText}</div>
              </div>
            )}
          </>
        )}
      </div>

      <form
        className="chat-composer"
        onSubmit={handleSubmit}
      >
        <input
          value={input}
          onChange={event => setInput(event.target.value)}
          placeholder="Ask about your workspace sources..."
          aria-label="Chat message"
        />
        {status === 'submitted' || status === 'streaming' ? (
          <button
            className="primary-button chat-send"
            type="button"
            onClick={stop}
          >
            Stop
          </button>
        ) : (
          <button
            className="primary-button chat-send"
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

  if (sessionPending) return <div className="loading-screen">Checking your session…</div>;
  if (!user) {
    return (
      <main className="auth-screen">
        <div className="auth-card">
          <span className="eyebrow">KNOWLEDGE BOOK</span>
          <h1>Source Lab</h1>
          <p>Sign in to test workspaces, source ingestion, and processing.</p>
          <button
            className="primary-button wide"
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
    <div className="app-shell">
      <header className="topbar">
        <div>
          <span className="eyebrow">KNOWLEDGE BOOK / TEST CONSOLE</span>
          <h1>Source Lab</h1>
        </div>
        <div className="user-actions">
          <span>{user.name || user.email}</span>
          <button
            className="ghost-button"
            onClick={() => signout()}
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="content">
        <div className="intro">
          <div>
            <p className="section-kicker">END-TO-END CHECK</p>
            <h2>Build a workspace, then feed it sources.</h2>
          </div>
          <span className="live-pill">
            <i /> API connected
          </span>
        </div>

        {message && <div className={`notice ${message.type}`}>{message.text}</div>}

        <section className="workspace-grid">
          <div className="panel">
            <div className="panel-heading">
              <div>
                <span className="step">01</span>
                <h3>Create workspace</h3>
              </div>
              <span className="count">{workspaces.length} total</span>
            </div>
            <form onSubmit={handleCreateWorkspace}>
              <label>
                Workspace title
                <input
                  required
                  minLength={5}
                  maxLength={50}
                  value={workspaceTitle}
                  onChange={event => setWorkspaceTitle(event.target.value)}
                  placeholder="My research space"
                />
              </label>
              <label>
                Description <span className="optional">optional</span>
                <textarea
                  minLength={10}
                  maxLength={300}
                  value={workspaceDescription}
                  onChange={event => setWorkspaceDescription(event.target.value)}
                  placeholder="What are you learning?"
                />
              </label>
              <button
                className="primary-button"
                disabled={loading}
              >
                Create workspace <span>→</span>
              </button>
            </form>
          </div>

          <div className="panel workspace-list">
            <div className="panel-heading">
              <div>
                <span className="step">02</span>
                <h3>Your workspaces</h3>
              </div>
            </div>
            {workspaces.length === 0 ? (
              <p className="empty">Create your first workspace to get started.</p>
            ) : (
              workspaces.map(workspace => (
                <div
                  className={`workspace-row ${workspace.id === selectedId ? 'selected' : ''}`}
                  key={workspace.id}
                >
                  <button onClick={() => setSelectedId(workspace.id)}>
                    <strong>{workspace.title}</strong>
                    <small>{workspace.description || 'No description'}</small>
                  </button>
                  <button
                    className="delete-button"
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

        <section className="source-section">
          <div className="source-header">
            <div>
              <p className="section-kicker">SOURCE INGESTION</p>
              <h2>{selectedWorkspace ? selectedWorkspace.title : 'Select a workspace'}</h2>
            </div>
            {selectedWorkspace && <span className="count">{sources.length} sources</span>}
          </div>
          <div className="source-grid">
            <div className="panel">
              <form onSubmit={handleCreateSource}>
                <label>
                  Source title
                  <input
                    required
                    maxLength={50}
                    value={sourceTitle}
                    onChange={event => setSourceTitle(event.target.value)}
                    placeholder="Give this source a name"
                  />
                </label>
                <label>
                  Source type
                  <select
                    value={sourceType}
                    onChange={event => setSourceType(event.target.value as Source['type'])}
                  >
                    <option value="WEBSITE">Website URL</option>
                    <option value="TEXT">Plain text</option>
                    <option value="PDF">PDF file</option>
                  </select>
                </label>
                {sourceType === 'WEBSITE' && (
                  <label>
                    Website URL
                    <input
                      required
                      type="url"
                      value={sourceUrl}
                      onChange={event => setSourceUrl(event.target.value)}
                      placeholder="https://example.com/article"
                    />
                  </label>
                )}
                {sourceType === 'TEXT' && (
                  <label>
                    Content
                    <textarea
                      required
                      value={sourceContent}
                      onChange={event => setSourceContent(event.target.value)}
                      placeholder="Paste text to index..."
                    />
                  </label>
                )}
                {sourceType === 'PDF' && (
                  <label>
                    PDF file
                    <input
                      required
                      id="source-file"
                      type="file"
                      accept="application/pdf"
                      onChange={event => setSourceFile(event.target.files?.[0] ?? null)}
                    />
                  </label>
                )}
                <button
                  className="primary-button"
                  disabled={loading || !selectedId}
                >
                  {loading ? 'Sending…' : 'Create source'} <span>→</span>
                </button>
                {!selectedId && <p className="hint">Create or select a workspace first.</p>}
              </form>
            </div>
            <div className="panel source-list">
              <div className="panel-heading">
                <div>
                  <span className="step">03</span>
                  <h3>Created sources</h3>
                </div>
              </div>
              {sources.length === 0 ? (
                <p className="empty">Sources created in this workspace will appear here.</p>
              ) : (
                sources.map(source => (
                  <div
                    className="source-row"
                    key={source.id}
                  >
                    <button
                      className="source-select"
                      onClick={() => openSource(source.id)}
                      disabled={sourceDetailLoading}
                    >
                      <div className={`source-icon ${source.type.toLowerCase()}`}>
                        {source.type === 'WEBSITE' ? '↗' : source.type === 'PDF' ? '▤' : '≡'}
                      </div>
                      <div className="source-info">
                        <strong>{source.title}</strong>
                        <small>
                          {source.type} · {source.status}
                        </small>
                      </div>
                    </button>
                    <button
                      className="delete-button"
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
          <section className="source-detail panel">
            <div className="source-detail-header">
              <div>
                <p className="section-kicker">SOURCE DETAIL</p>
                <h2>{selectedSource.title}</h2>
                <span className="count">
                  {selectedSource.type} · {selectedSource.status}
                </span>
              </div>
              <button
                className="ghost-button"
                onClick={() => setSelectedSource(null)}
              >
                Close ×
              </button>
            </div>
            {selectedSource.type === 'PDF' && selectedSource.url ? (
              <iframe
                className="pdf-preview"
                src={selectedSource.url}
                title={selectedSource.title}
              />
            ) : (
              <div className="source-content">
                {selectedSource.type === 'WEBSITE' && selectedSource.url && (
                  <a
                    href={selectedSource.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {selectedSource.url}
                  </a>
                )}
                <pre>
                  {selectedSource.content?.trim() ||
                    'Content is not available yet. The source may still be processing.'}
                </pre>
              </div>
            )}
          </section>
        )}

        <section className="conversation-section">
          <div className="source-header">
            <div>
              <p className="section-kicker">CONVERSATION API</p>
              <h2>{selectedWorkspace ? selectedWorkspace.title : 'Select a workspace'}</h2>
            </div>
            {selectedWorkspace && (
              <span className="count">{conversations.length} conversations</span>
            )}
          </div>
          <div className="conversation-panel panel">
            <div className="panel-heading">
              <div>
                <span className="step">04</span>
                <h3>Conversation endpoints</h3>
              </div>
              <button
                className="ghost-button"
                onClick={deleteAllConversations}
                disabled={!selectedId || !conversations.length}
              >
                Delete all
              </button>
            </div>
            <button
              className="primary-button"
              onClick={createConversation}
              disabled={loading || !selectedId}
            >
              {loading ? 'Sending…' : 'Create conversation'} <span>→</span>
            </button>
            {!selectedId && <p className="hint">Create or select a workspace first.</p>}
            <div className="conversation-list">
              {conversations.length === 0 ? (
                <p className="empty">Conversations created in this workspace will appear here.</p>
              ) : (
                conversations.map(conversation => (
                  <div
                    className={`conversation-row ${selectedConversationId === conversation.id ? 'selected' : ''}`}
                    key={conversation.id}
                  >
                    <button
                      className="conversation-select"
                      onClick={() => setSelectedConversationId(conversation.id)}
                      aria-pressed={selectedConversationId === conversation.id}
                    >
                      <div className="conversation-info">
                        <strong>{conversation.title}</strong>
                        <small>
                          {conversation.id} ·{' '}
                          <span
                            className={`conversation-status ${conversation.status.toLowerCase()}`}
                          >
                            {conversation.status}
                          </span>
                        </small>
                      </div>
                    </button>
                    <button
                      className="delete-button"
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
