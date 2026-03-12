/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { auth, db } from './firebase';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { collection, query, where, onSnapshot, setDoc, doc, deleteDoc, orderBy } from 'firebase/firestore';
import Login from './components/Login';
import { 
  MessageSquare, 
  Image as ImageIcon, 
  Video, 
  Send, 
  Search, 
  History, 
  Settings, 
  Sparkles, 
  Plus, 
  Trash2, 
  Upload, 
  X,
  Loader2,
  ChevronRight,
  Globe,
  Palette,
  MonitorPlay,
  Menu,
  Copy,
  Check
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { chatWithGemini, generateImage } from './services/gemini';
import { generatePDF, generateDocx, generatePpptx } from './services/docGen';
import { AIService, ChatSession, Message, ImageStyle, ImageGenerationParams } from './types';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  
  const [activeService, setActiveService] = useState<'chat' | 'image'>('chat');
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  
  // Image Generation State
  const [imageStyle, setImageStyle] = useState<ImageStyle>(() => {
    const saved = localStorage.getItem('seedream_image_style');
    return (saved as ImageStyle) || 'realistic';
  });
  const [refImage, setRefImage] = useState<string | null>(null);
  const [generatedImage, setGeneratedImage] = useState<string | null>(null);
  
  // File Upload State
  const [attachments, setAttachments] = useState<{ name: string, type: string, data: string }[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setIsAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!isAuthReady || !user) return;

    const q = query(
      collection(db, 'sessions'),
      where('userId', '==', user.uid),
      orderBy('updatedAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetchedSessions: ChatSession[] = [];
      snapshot.forEach((doc) => {
        const data = doc.data();
        fetchedSessions.push({
          id: doc.id,
          title: data.title,
          messages: JSON.parse(data.messages || '[]'),
          updatedAt: data.updatedAt
        });
      });
      
      setSessions(fetchedSessions);
      if (fetchedSessions.length > 0 && !currentSessionId) {
        setCurrentSessionId(fetchedSessions[0].id);
      } else if (fetchedSessions.length === 0) {
        createNewSession();
      }
    }, (error) => {
      console.error("Firestore Error: ", error);
    });

    return () => unsubscribe();
  }, [user, isAuthReady]);

  useEffect(() => {
    localStorage.setItem('seedream_image_style', imageStyle);
  }, [imageStyle]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [sessions, currentSessionId]);

  const createNewSession = async () => {
    if (!user) return;
    const newSession: ChatSession = {
      id: Date.now().toString(),
      title: 'New Chat',
      messages: [],
      updatedAt: Date.now()
    };
    
    try {
      await setDoc(doc(db, 'sessions', newSession.id), {
        userId: user.uid,
        title: newSession.title,
        messages: JSON.stringify(newSession.messages),
        updatedAt: newSession.updatedAt
      });
      setCurrentSessionId(newSession.id);
    } catch (error) {
      console.error('Error creating session:', error);
    }
  };

  const deleteSession = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user) return;
    
    try {
      await deleteDoc(doc(db, 'sessions', id));
      if (currentSessionId === id) {
        const remaining = sessions.filter(s => s.id !== id);
        setCurrentSessionId(remaining.length > 0 ? remaining[0].id : null);
      }
    } catch (error) {
      console.error('Error deleting session:', error);
    }
  };

  const currentSession = sessions.find(s => s.id === currentSessionId);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    Array.from(files).forEach(file => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const base64 = event.target?.result as string;
        setAttachments(prev => [...prev, {
          name: file.name,
          type: file.type,
          data: base64
        }]);
      };
      reader.readAsDataURL(file);
    });
    
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeAttachment = (index: number) => {
    setAttachments(prev => prev.filter((_, i) => i !== index));
  };

  const updateSessionInFirestore = async (sessionId: string, messages: Message[], title?: string) => {
    if (!user) return;
    try {
      const sessionRef = doc(db, 'sessions', sessionId);
      const updateData: any = {
        messages: JSON.stringify(messages),
        updatedAt: Date.now()
      };
      if (title) updateData.title = title;
      
      await setDoc(sessionRef, updateData, { merge: true });
    } catch (error) {
      console.error('Error updating session:', error);
    }
  };

  const handleSendMessage = async () => {
    if ((!input.trim() && attachments.length === 0) || !currentSessionId || isLoading || !currentSession) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: input,
      timestamp: Date.now(),
      attachments: attachments.length > 0 ? [...attachments] : undefined
    };

    const updatedMessages = [...currentSession.messages, userMessage];

    setSessions(prev => prev.map(s => 
      s.id === currentSessionId 
        ? { ...s, messages: updatedMessages, updatedAt: Date.now() }
        : s
    ));
    
    await updateSessionInFirestore(currentSessionId, updatedMessages);
    
    const currentInput = input;
    const currentAttachments = [...attachments];
    
    setInput('');
    setAttachments([]);
    setIsLoading(true);

    try {
      const history = currentSession?.messages.map(m => ({
        role: m.role,
        parts: [{ text: m.content }]
      })) || [];

      const response = await chatWithGemini(currentInput, history, currentAttachments);
      
      let modelMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'model',
        content: response.text || "I'm sorry, I couldn't process that.",
        timestamp: Date.now(),
        groundingMetadata: response.groundingMetadata
      };

      let finalMessages = [...updatedMessages, modelMessage];

      // Handle Function Calls
      if (response.functionCalls) {
        for (const call of response.functionCalls) {
          if (call.name === 'generate_image') {
            const { prompt, style } = call.args as any;
            modelMessage.generatedMedia = { type: 'image', status: 'Generating image...' };
            
            finalMessages = [...updatedMessages, modelMessage];
            setSessions(prev => prev.map(s => 
              s.id === currentSessionId ? { ...s, messages: finalMessages } : s
            ));
            await updateSessionInFirestore(currentSessionId, finalMessages);

            try {
              const url = await generateImage({ prompt, style: style || 'realistic' });
              
              const resolvedMessages = finalMessages.map(m => 
                m.id === modelMessage.id 
                  ? { ...m, generatedMedia: { type: 'image', url, status: 'Completed' } as any }
                  : m
              );
              
              setSessions(prev => prev.map(s => 
                s.id === currentSessionId 
                  ? { ...s, messages: resolvedMessages }
                  : s
              ));
              await updateSessionInFirestore(currentSessionId, resolvedMessages);
            } catch (err) {
              const failedMessages = finalMessages.map(m => 
                m.id === modelMessage.id 
                  ? { ...m, generatedMedia: { type: 'image', status: 'Failed to generate image.' } as any }
                  : m
              );
              setSessions(prev => prev.map(s => 
                s.id === currentSessionId 
                  ? { ...s, messages: failedMessages }
                  : s
              ));
              await updateSessionInFirestore(currentSessionId, failedMessages);
            }
          } else if (call.name === 'generate_document') {
            const { type, title, content, sections } = call.args as any;
            try {
              if (type === 'pdf') {
                generatePDF(title, content, sections);
              } else if (type === 'docx') {
                await generateDocx(title, content, sections);
              } else if (type === 'pptx') {
                generatePpptx(title, content, sections);
              }
              modelMessage.content += `\n\n✅ **${type.toUpperCase()} document generated:** ${title}`;
            } catch (err) {
              modelMessage.content += `\n\n❌ Failed to generate ${type.toUpperCase()} document.`;
            }
            
            finalMessages = [...updatedMessages, modelMessage];
            setSessions(prev => prev.map(s => 
              s.id === currentSessionId ? { ...s, messages: finalMessages } : s
            ));
            await updateSessionInFirestore(currentSessionId, finalMessages);
          }
        }
      } else {
        let newTitle = currentSession.title;
        if (currentSession.messages.length === 0) {
          newTitle = currentInput.slice(0, 30) + (currentInput.length > 30 ? '...' : '');
        }

        setSessions(prev => prev.map(s => 
          s.id === currentSessionId 
            ? { 
                ...s, 
                messages: finalMessages, 
                title: newTitle,
                updatedAt: Date.now() 
              }
            : s
        ));
        await updateSessionInFirestore(currentSessionId, finalMessages, newTitle !== currentSession.title ? newTitle : undefined);
      }
    } catch (error) {
      console.error(error);
      const errorMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'model',
        content: "I encountered an error processing your request.",
        timestamp: Date.now()
      };
      const errorMessages = [...updatedMessages, errorMessage];
      setSessions(prev => prev.map(s => 
        s.id === currentSessionId ? { ...s, messages: errorMessages } : s
      ));
      await updateSessionInFirestore(currentSessionId, errorMessages);
    } finally {
      setIsLoading(false);
    }
  };

  const handleImageGenerate = async () => {
    if (!input.trim() || isLoading) return;
    setIsLoading(true);
    setGeneratedImage(null);

    try {
      const url = await generateImage({
        prompt: input,
        style: imageStyle,
        referenceImage: refImage || undefined
      });
      setGeneratedImage(url);
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setRefImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const filteredSessions = sessions.filter(s => 
    s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    s.messages.some(m => m.content.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  if (!isAuthReady) {
    return (
      <div className="min-h-screen bg-neutral-950 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <Login />;
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-neutral-950 font-sans relative">
      {/* Sidebar Overlay for Mobile */}
      <AnimatePresence>
        {isSidebarOpen && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsSidebarOpen(false)}
            className="fixed inset-0 bg-black/60 z-40 lg:hidden"
          />
        )}
      </AnimatePresence>

      {/* Sidebar */}
      <aside className={cn(
        "fixed inset-y-0 left-0 z-50 w-72 border-r border-white/5 bg-neutral-900 flex flex-col transition-transform duration-300 lg:relative lg:translate-x-0",
        isSidebarOpen ? "translate-x-0" : "-translate-x-full"
      )}>
        <div className="p-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500 flex items-center justify-center shadow-lg shadow-emerald-500/20">
              <Sparkles className="text-white w-6 h-6" />
            </div>
            <h1 className="text-xl font-display font-bold tracking-tight">Seedream <span className="text-emerald-500">5.0</span></h1>
          </div>
          <button 
            onClick={() => setIsSidebarOpen(false)}
            className="lg:hidden p-2 hover:bg-white/5 rounded-lg"
          >
            <X className="w-5 h-5 text-neutral-400" />
          </button>
        </div>

        <div className="px-4 mb-6">
          <button 
            onClick={createNewSession}
            className="w-full py-3 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-3 transition-all group"
          >
            <Plus className="w-5 h-5 text-emerald-500 group-hover:scale-110 transition-transform" />
            <span className="font-medium">New Session</span>
          </button>
        </div>

        <div className="px-4 mb-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500" />
            <input 
              type="text" 
              placeholder="Search history..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-neutral-800/50 border border-white/5 rounded-lg py-2 pl-10 pr-4 text-sm focus:outline-none focus:border-emerald-500/50 transition-colors"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 space-y-1">
          {filteredSessions.map(session => (
            <div key={session.id} className="group relative">
              <button
                onClick={() => {
                  setCurrentSessionId(session.id);
                  if (window.innerWidth < 1024) setIsSidebarOpen(false);
                }}
                className={cn(
                  "w-full text-left px-4 py-3 rounded-xl flex items-center gap-3 transition-all",
                  currentSessionId === session.id ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" : "hover:bg-white/5 text-neutral-400"
                )}
              >
                <History className="w-4 h-4 flex-shrink-0" />
                <span className="truncate text-sm font-medium pr-6">{session.title}</span>
              </button>
              <button 
                onClick={(e) => deleteSession(session.id, e)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-neutral-600 hover:text-red-500 hover:bg-red-500/10 opacity-0 group-hover:opacity-100 transition-all"
                title="Delete session"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="p-4 border-t border-white/5">
          <div className="flex items-center gap-3 p-3 rounded-xl bg-white/5">
            <div className="w-8 h-8 rounded-full bg-neutral-700 flex items-center justify-center text-xs font-bold">U</div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium truncate">{user.displayName || 'User Account'}</p>
              <p className="text-[10px] text-neutral-500 truncate">{user.email}</p>
            </div>
            <button onClick={() => signOut(auth)} className="p-2 hover:bg-white/5 rounded-lg transition-colors">
              <Settings className="w-4 h-4 text-neutral-500 hover:text-white" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col relative w-full">
        {/* Header Navigation */}
        <header className="h-16 border-b border-white/5 flex items-center justify-between px-4 lg:px-8 bg-neutral-950/50 backdrop-blur-md sticky top-0 z-10">
          <div className="flex items-center gap-4 lg:gap-6">
            <button 
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="p-2 hover:bg-white/5 rounded-lg transition-colors"
            >
              <Menu className="w-6 h-6 text-neutral-400" />
            </button>
            <div className="flex items-center gap-2 lg:gap-6">
              <button 
                onClick={() => setActiveService('chat')}
                className={cn(
                  "flex items-center gap-2 px-3 lg:px-4 py-2 rounded-lg text-sm font-medium transition-all",
                  activeService === 'chat' ? "bg-emerald-500 text-white" : "text-neutral-400 hover:text-white"
                )}
              >
                <MessageSquare className="w-4 h-4" />
                <span className="hidden sm:inline">Chat</span>
              </button>
              <button 
                onClick={() => setActiveService('image')}
                className={cn(
                  "flex items-center gap-2 px-3 lg:px-4 py-2 rounded-lg text-sm font-medium transition-all",
                  activeService === 'image' ? "bg-emerald-500 text-white" : "text-neutral-400 hover:text-white"
                )}
              >
                <ImageIcon className="w-4 h-4" />
                <span className="hidden sm:inline">Image</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20">
              <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-[10px] font-bold text-emerald-500 uppercase tracking-wider">Gemini 3.1 Pro</span>
            </div>
          </div>
        </header>

        {/* Content Area */}
        <div className="flex-1 overflow-hidden relative flex flex-col">
          {activeService === 'chat' && (
            <>
              <div ref={scrollRef} className="flex-1 overflow-y-auto p-8 space-y-6">
                {currentSession?.messages.length === 0 && (
                  <div className="h-full flex flex-col items-center justify-center text-center space-y-6 max-w-2xl mx-auto">
                    <div className="w-20 h-20 rounded-3xl bg-emerald-500/10 flex items-center justify-center">
                      <Sparkles className="w-10 h-10 text-emerald-500" />
                    </div>
                    <div className="space-y-2">
                      <h2 className="text-3xl font-display font-bold">How can I help you today?</h2>
                      <p className="text-neutral-400">I'm Seedream 5.0 Lite, powered by Gemini. I can help with coding, writing, research, and more.</p>
                    </div>
                    <div className="grid grid-cols-2 gap-4 w-full">
                      {['Latest tech news', 'Write a poem about AI', 'Explain quantum physics', 'Help me with React'].map(suggestion => (
                        <button 
                          key={suggestion}
                          onClick={() => setInput(suggestion)}
                          className="p-4 rounded-xl bg-white/5 border border-white/10 hover:border-emerald-500/30 text-left text-sm transition-all"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {currentSession?.messages.map(message => (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    key={message.id} 
                    className={cn(
                      "flex gap-4 max-w-4xl",
                      message.role === 'user' ? "ml-auto flex-row-reverse" : "mr-auto"
                    )}
                  >
                    <div className={cn(
                      "w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0",
                      message.role === 'user' ? "bg-emerald-600" : "bg-neutral-800"
                    )}>
                      {message.role === 'user' ? 'U' : <Sparkles className="w-4 h-4 text-emerald-500" />}
                    </div>
                    <div className={cn(
                      "space-y-2 p-4 rounded-2xl relative group/msg",
                      message.role === 'user' ? "bg-emerald-500/10 border border-emerald-500/20" : "bg-white/5 border border-white/10"
                    )}>
                      <button 
                        onClick={() => handleCopy(message.content, message.id)}
                        className="absolute top-2 right-2 p-1.5 rounded-lg bg-white/5 opacity-0 group-hover/msg:opacity-100 transition-opacity hover:bg-white/10"
                        title="Copy message"
                      >
                        {copiedId === message.id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3 text-neutral-400" />}
                      </button>

                      <div className="markdown-content pr-6">
                        <ReactMarkdown>{message.content}</ReactMarkdown>
                      </div>

                      {message.attachments && message.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-2">
                          {message.attachments.map((file, i) => (
                            <div key={i} className="flex items-center gap-2 bg-white/5 border border-white/10 px-2 py-1 rounded text-[10px] text-neutral-400">
                              <span className="truncate max-w-[100px]">{file.name}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {message.generatedMedia && (
                        <div className="mt-4 rounded-xl overflow-hidden border border-white/10 bg-black/20">
                          {message.generatedMedia.type === 'image' ? (
                            message.generatedMedia.url ? (
                              <img src={message.generatedMedia.url} className="w-full h-auto" />
                            ) : (
                              <div className="p-8 flex flex-col items-center gap-3">
                                <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
                                <p className="text-[10px] text-neutral-500">{message.generatedMedia.status}</p>
                              </div>
                            )
                          ) : (
                            message.generatedMedia.url ? (
                              <video src={message.generatedMedia.url} controls className="w-full h-auto" />
                            ) : (
                              <div className="p-8 flex flex-col items-center gap-3">
                                <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
                                <p className="text-[10px] text-neutral-500">{message.generatedMedia.status}</p>
                              </div>
                            )
                          )}
                        </div>
                      )}
                      {message.groundingMetadata?.groundingChunks && (
                        <div className="mt-4 pt-4 border-t border-white/5 space-y-2">
                          <div className="flex items-center gap-2 text-[10px] text-neutral-500">
                            <Globe className="w-3 h-3" />
                            <span>Sources from Google Search:</span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {message.groundingMetadata.groundingChunks.map((chunk: any, i: number) => (
                              chunk.web && (
                                <a 
                                  key={i}
                                  href={chunk.web.uri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[10px] bg-white/5 hover:bg-white/10 px-2 py-1 rounded border border-white/10 text-emerald-400 truncate max-w-[200px]"
                                >
                                  {chunk.web.title || chunk.web.uri}
                                </a>
                              )
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </motion.div>
                ))}
                {isLoading && (
                  <div className="flex gap-4 mr-auto">
                    <div className="w-8 h-8 rounded-lg bg-neutral-800 flex items-center justify-center">
                      <Loader2 className="w-4 h-4 text-emerald-500 animate-spin" />
                    </div>
                    <div className="bg-white/5 border border-white/10 p-4 rounded-2xl">
                      <div className="flex gap-1">
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500/50 animate-bounce" />
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500/50 animate-bounce [animation-delay:0.2s]" />
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500/50 animate-bounce [animation-delay:0.4s]" />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-8 pt-0">
                <div className="max-w-4xl mx-auto relative">
                  {attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-2 p-2 bg-white/5 rounded-xl border border-white/10">
                      {attachments.map((file, i) => (
                        <div key={i} className="flex items-center gap-2 bg-neutral-800 px-2 py-1 rounded-lg text-xs group">
                          <span className="truncate max-w-[150px]">{file.name}</span>
                          <button 
                            onClick={() => removeAttachment(i)}
                            className="text-neutral-500 hover:text-red-400 transition-colors"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    onChange={handleFileUpload} 
                    multiple 
                    className="hidden" 
                    accept="image/*,video/*,application/pdf"
                  />
                  <textarea 
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendMessage();
                      }
                    }}
                    placeholder="Ask me anything or upload files..."
                    className="w-full bg-neutral-900 border border-white/10 rounded-2xl py-4 pl-14 pr-16 focus:outline-none focus:border-emerald-500/50 transition-all resize-none min-h-[60px] max-h-[200px]"
                    rows={1}
                  />
                  <button 
                    onClick={() => fileInputRef.current?.click()}
                    className="absolute left-4 bottom-4 p-2 rounded-xl text-neutral-400 hover:text-emerald-500 transition-colors"
                    title="Upload files"
                  >
                    <Upload className="w-5 h-5" />
                  </button>
                  <button 
                    onClick={handleSendMessage}
                    disabled={isLoading || (!input.trim() && attachments.length === 0)}
                    className="absolute right-3 bottom-3 p-2 rounded-xl bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  >
                    {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                  </button>
                </div>
                <p className="text-center text-[10px] text-neutral-600 mt-4">Seedream 5.0 Lite can make mistakes. Check important info.</p>
              </div>
            </>
          )}

          {activeService === 'image' && (
            <div className="flex-1 overflow-y-auto p-8">
              <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-8">
                <div className="space-y-8">
                  <div className="space-y-4">
                    <h2 className="text-2xl font-display font-bold">Image Studio</h2>
                    <p className="text-neutral-400 text-sm">Create stunning visuals with advanced style controls and reference images.</p>
                  </div>

                  <div className="space-y-6">
                    <div className="space-y-3">
                      <label className="text-sm font-medium text-neutral-300">Prompt</label>
                      <textarea 
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        placeholder="Describe the image you want to create..."
                        className="w-full bg-neutral-900 border border-white/10 rounded-xl p-4 focus:outline-none focus:border-emerald-500/50 transition-all min-h-[120px]"
                      />
                    </div>

                    <div className="space-y-3">
                      <label className="text-sm font-medium text-neutral-300 flex items-center gap-2">
                        <Palette className="w-4 h-4" />
                        Select Style
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {(['realistic', 'cartoon', 'abstract', 'anime', 'impressionist', 'none'] as ImageStyle[]).map(style => (
                          <button
                            key={style}
                            onClick={() => setImageStyle(style)}
                            className={cn(
                              "py-2 px-3 rounded-lg text-xs font-medium border transition-all capitalize",
                              imageStyle === style ? "bg-emerald-500/10 border-emerald-500 text-emerald-500" : "bg-white/5 border-white/5 text-neutral-400 hover:bg-white/10"
                            )}
                          >
                            {style}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-3">
                      <label className="text-sm font-medium text-neutral-300 flex items-center gap-2">
                        <Upload className="w-4 h-4" />
                        Reference Image (Optional)
                      </label>
                      <div className="flex gap-4 items-start">
                        <label className="flex-1 h-32 rounded-xl border-2 border-dashed border-white/10 hover:border-emerald-500/30 flex flex-col items-center justify-center cursor-pointer transition-all bg-white/5">
                          <input type="file" className="hidden" accept="image/*" onChange={handleFileChange} />
                          {refImage ? (
                            <img src={refImage} className="h-full w-full object-cover rounded-lg" />
                          ) : (
                            <>
                              <Plus className="w-6 h-6 text-neutral-500 mb-2" />
                              <span className="text-xs text-neutral-500">Upload reference</span>
                            </>
                          )}
                        </label>
                        {refImage && (
                          <button 
                            onClick={() => setRefImage(null)}
                            className="p-2 rounded-lg bg-red-500/10 text-red-500 hover:bg-red-500/20"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <button 
                      onClick={handleImageGenerate}
                      disabled={isLoading || !input.trim()}
                      className="w-full py-4 rounded-xl bg-emerald-500 text-white font-bold hover:bg-emerald-600 disabled:opacity-50 transition-all flex items-center justify-center gap-3"
                    >
                      {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
                      Generate Masterpiece
                    </button>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center min-h-[400px] rounded-3xl bg-neutral-900 border border-white/5 relative overflow-hidden">
                  {generatedImage ? (
                    <img src={generatedImage} className="w-full h-full object-contain" />
                  ) : isLoading ? (
                    <div className="flex flex-col items-center gap-4">
                      <Loader2 className="w-12 h-12 text-emerald-500 animate-spin" />
                      <p className="text-sm text-neutral-500">Dreaming up your image...</p>
                    </div>
                  ) : (
                    <div className="text-center space-y-4 p-8">
                      <div className="w-16 h-16 rounded-2xl bg-white/5 flex items-center justify-center mx-auto">
                        <ImageIcon className="w-8 h-8 text-neutral-700" />
                      </div>
                      <p className="text-sm text-neutral-600">Your generated image will appear here</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
