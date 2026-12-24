import React, { useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import type { ChatMessage, ConversationThread } from '../types';
import { formatLatency, formatTime } from '../utils/language';

interface ChatScreenProps {
  threads: ConversationThread[];
  activeThreadId: string;
  isThinking: boolean;
  onSelectThread: (id: string) => void;
  onNewThread: () => void;
  onClearThread: () => void;
  onDeleteThread: (id: string) => void;
  onReplay: (msg: ChatMessage) => void;
  onSendText: (text: string) => void;
}

export function ChatScreen({
  threads,
  activeThreadId,
  isThinking,
  onSelectThread,
  onNewThread,
  onClearThread,
  onDeleteThread,
  onReplay,
  onSendText,
}: ChatScreenProps) {
  const [draft, setDraft] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0];
  const messages = activeThread?.messages ?? [];

  const handleCopy = async (id: string, text: string) => {
    await Clipboard.setStringAsync(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  const submit = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setDraft('');
    onSendText(trimmed);
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      {/* Local thread strip */}
      <View style={styles.header}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.threads}>
          {threads.map((t) => {
            const active = t.id === activeThread?.id;
            return (
              <View key={t.id} style={[styles.threadChip, active && styles.threadChipActive]}>
                <Pressable onPress={() => onSelectThread(t.id)}>
                  <Text numberOfLines={1} style={[styles.threadTitle, active && { color: '#FFF' }]}>
                    {t.title}
                  </Text>
                </Pressable>
                {threads.length > 1 && (
                  <Pressable onPress={() => onDeleteThread(t.id)} hitSlop={8}>
                    <Ionicons name="close" size={14} color="#64748B" />
                  </Pressable>
                )}
              </View>
            );
          })}
        </ScrollView>

        <View style={styles.actions}>
          <Pressable onPress={onNewThread} style={styles.newBtn}>
            <Ionicons name="add" size={16} color="#FFF" />
            <Text style={styles.newText}>New</Text>
          </Pressable>
          {messages.length > 0 && (
            <Pressable onPress={onClearThread} style={styles.clearBtn}>
              <Ionicons name="trash-outline" size={16} color="#94A3B8" />
            </Pressable>
          )}
        </View>
      </View>

      <FlatList
        data={messages}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No messages yet</Text>
            <Text style={styles.emptySub}>
              Conversations stay on this device only. No database or login required.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const isUser = item.role === 'user';
          return (
            <View style={[styles.msgWrap, isUser ? styles.alignEnd : styles.alignStart]}>
              <Text style={styles.msgMeta}>
                {isUser ? 'You' : 'SYNO AI'} · {formatTime(item.timestamp)}
                {!isUser && item.firstTokenMs ? ` · ${formatLatency(item.firstTokenMs)}` : ''}
              </Text>
              <View style={[styles.bubble, isUser ? styles.userBubble : styles.aiBubble]}>
                <Text style={styles.bubbleText}>
                  {item.error ? item.error : item.text || '…'}
                </Text>
              </View>
              {!isUser && !item.error && !item.isStreaming && item.text ? (
                <View style={styles.msgActions}>
                  <Pressable onPress={() => onReplay(item)} style={styles.actionLink}>
                    <Ionicons name="volume-high-outline" size={14} color="#94A3B8" />
                    <Text style={styles.actionText}>Speak</Text>
                  </Pressable>
                  <Pressable onPress={() => void handleCopy(item.id, item.text)} style={styles.actionLink}>
                    <Ionicons
                      name={copiedId === item.id ? 'checkmark' : 'copy-outline'}
                      size={14}
                      color={copiedId === item.id ? '#A78BFA' : '#94A3B8'}
                    />
                    <Text style={[styles.actionText, copiedId === item.id && { color: '#A78BFA' }]}>
                      {copiedId === item.id ? 'Copied' : 'Copy'}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        }}
      />

      <View style={styles.inputRow}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Ask in Hindi, English, or Hinglish…"
          placeholderTextColor="#64748B"
          style={styles.input}
          returnKeyType="send"
          onSubmitEditing={submit}
        />
        <Pressable
          onPress={submit}
          disabled={!draft.trim() || isThinking}
          style={[styles.sendBtn, (!draft.trim() || isThinking) && { opacity: 0.4 }]}
        >
          <Ionicons name="arrow-up" size={20} color="#FFF" />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
    gap: 8,
  },
  threads: { gap: 8, alignItems: 'center', paddingRight: 8 },
  threadChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#0C1121',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  threadChipActive: {
    backgroundColor: '#1B2245',
    borderColor: 'rgba(129,140,248,0.45)',
  },
  threadTitle: { color: '#94A3B8', fontSize: 12, fontWeight: '600', maxWidth: 120 },
  actions: { flexDirection: 'row', gap: 6 },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#4F46E5',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  newText: { color: '#FFF', fontSize: 12, fontWeight: '600' },
  clearBtn: {
    padding: 7,
    borderRadius: 10,
    backgroundColor: '#0D1326',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  list: { padding: 16, gap: 14, flexGrow: 1 },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 60 },
  emptyTitle: { color: '#FFF', fontSize: 18, fontWeight: '600', marginBottom: 6 },
  emptySub: { color: '#7B8AA5', fontSize: 13, textAlign: 'center', maxWidth: 260 },
  msgWrap: { maxWidth: '88%', gap: 4 },
  alignEnd: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  alignStart: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  msgMeta: { fontSize: 11, color: '#64748B' },
  bubble: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 16,
    borderWidth: 1,
  },
  userBubble: {
    backgroundColor: '#222450',
    borderColor: 'rgba(129,140,248,0.28)',
  },
  aiBubble: {
    backgroundColor: '#0C1223',
    borderColor: 'rgba(255,255,255,0.08)',
  },
  bubbleText: { color: '#F1F5F9', fontSize: 15, lineHeight: 22 },
  msgActions: { flexDirection: 'row', gap: 12, marginTop: 2 },
  actionLink: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  actionText: { color: '#94A3B8', fontSize: 12 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
    backgroundColor: '#060913',
  },
  input: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#0D1324',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 14,
    color: '#FFF',
    fontSize: 14,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#6366F1',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
