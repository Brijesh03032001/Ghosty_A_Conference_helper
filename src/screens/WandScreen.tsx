import { useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { Search, WandSparkles } from 'lucide-react-native';

import { useAppNavigation } from '../navigation/types';
import { AIError, askNetwork, AskResult } from '../services/ai';
import { useGhostyStore } from '../store/useGhostyStore';
import { colors } from '../theme/colors';
import { Contact, NetworkSearchResult } from '../types';

type WandTab = 'job' | 'referral';

const referralPrompts = [
  'Who can introduce me to a hiring manager?',
  'Who could refer me for an internship?',
  'Who works at a company I am targeting?',
  'Who offered to help or mentor me?'
];

/** Keyword match used when the AI can't be reached. */
function keywordSearch(query: string, contacts: Contact[]): NetworkSearchResult[] {
  const tokens = query.toLowerCase().split(/\W+/).filter((token) => token.length > 2);
  return contacts
    .map((contact) => {
      const haystack = [contact.name, contact.company, contact.role, contact.intentTag, contact.contextSnippet, ...contact.keyDetails]
        .join(' ')
        .toLowerCase();
      const hits = tokens.filter((token) => haystack.includes(token));
      return { contact, hits };
    })
    .filter((item) => item.hits.length > 0)
    .sort((a, b) => b.hits.length - a.hits.length || b.contact.valueScore - a.contact.valueScore)
    .slice(0, 5)
    .map(({ contact, hits }) => ({
      contact,
      reason: `Matches “${hits.join('”, “')}” in what you captured.`,
      suggestedAsk: `Ask ${contact.name.split(' ')[0]} whether they can help with: ${query}`
    }));
}

export function WandScreen() {
  const navigation = useAppNavigation();
  const onOpenContact = (contactId: string) => navigation.navigate('ContactDetail', { contactId });
  const contacts = useGhostyStore((state) => state.contacts);
  const [activeTab, setActiveTab] = useState<WandTab>('job');
  const [jobQuery, setJobQuery] = useState('');
  const [referralQuery, setReferralQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState<string | null>(null);
  const [results, setResults] = useState<NetworkSearchResult[]>([]);
  const [answer, setAnswer] = useState('');
  const [stats, setStats] = useState<AskResult['stats'] | null>(null);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const query = activeTab === 'job' ? jobQuery : referralQuery;

  const runSearch = async (raw: string) => {
    const q = raw.trim();
    if (!q || searching) return;
    // Results appear below the input; don't leave the keyboard covering them.
    Keyboard.dismiss();
    setSearching(true);
    setNotice(null);
    setAnswer('');
    setStats(null);
    setSubmittedQuery(q);
    try {
      const response = await askNetwork(q);
      const byId = new Map(contacts.map((contact) => [contact.id, contact]));
      setResults(
        response.results.flatMap((match) => {
          const contact = byId.get(match.contactId);
          return contact
            ? [{ contact, reason: match.reason, suggestedAsk: match.suggestedAsk, matchedBy: match.matchedBy }]
            : [];
        })
      );
      setAnswer(response.answer);
      setStats(response.stats);
    } catch (error) {
      setResults(keywordSearch(q, contacts));
      setNotice(
        error instanceof AIError && error.code === 'offline'
          ? 'Offline: showing keyword matches instead of AI matches.'
          : 'AI search failed, so these are keyword matches.'
      );
    } finally {
      setSearching(false);
    }
  };

  const handleSearch = () => runSearch(query);

  const handlePromptTap = (prompt: string) => {
    setReferralQuery(prompt);
    runSearch(prompt);
  };

  if (contacts.length === 0) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <View style={styles.wandIcon}>
            <WandSparkles size={24} color={colors.black} />
          </View>
          <View style={styles.headerText}>
            <Text style={styles.title}>Magic Wand Assist</Text>
            <Text style={styles.subtitle}>Ask Ghosty who in your network can help.</Text>
          </View>
        </View>
        <View style={styles.emptyBlock}>
          <Text style={styles.emptyText}>
            Your network is empty so far. Log conversations from Events and the Wand will search them for you.
          </Text>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.wandIcon}>
          <WandSparkles size={24} color={colors.black} />
        </View>
        <View style={styles.headerText}>
          <Text style={styles.title}>Magic Wand Assist</Text>
          <Text style={styles.subtitle}>Ask Ghosty who in your network can help.</Text>
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.tabRow}>
        <Pressable
          style={[styles.tab, activeTab === 'job' && styles.tabActive]}
          onPress={() => { setActiveTab('job'); setSubmittedQuery(null); }}
        >
          <Text style={[styles.tabText, activeTab === 'job' && styles.tabTextActive]}>
            Ask Ghosty
          </Text>
        </Pressable>
        <Pressable
          style={[styles.tab, activeTab === 'referral' && styles.tabActive]}
          onPress={() => { setActiveTab('referral'); setSubmittedQuery(null); }}
        >
          <Text style={[styles.tabText, activeTab === 'referral' && styles.tabTextActive]}>
            Referral Assist
          </Text>
        </Pressable>
      </View>

      {/* Job Search Tab */}
      {activeTab === 'job' && (
        <View style={styles.searchCard}>
          <View style={styles.iconCenter}>
            <WandSparkles size={28} color={colors.amber} />
          </View>
          <Text style={styles.cardTitle}>Ask about anyone you met</Text>
          <Text style={styles.cardSubtitle}>
            Ghosty searches everything you captured, by meaning as well as keywords.
          </Text>
          <View style={styles.inputRow}>
            <TextInput
              value={jobQuery}
              onChangeText={setJobQuery}
              style={styles.searchInput}
              placeholder="e.g. Who works on robotics?"
              placeholderTextColor={colors.textMuted}
              onSubmitEditing={handleSearch}
              returnKeyType="search"
              testID="ask-input"
            />
            <Pressable style={styles.searchButton} onPress={handleSearch} accessibilityLabel="Ask" testID="ask-submit">
              {searching ? (
                <ActivityIndicator size="small" color={colors.black} />
              ) : (
                <Search size={18} color={colors.black} />
              )}
            </Pressable>
          </View>
        </View>
      )}

      {/* Referral Assist Tab */}
      {activeTab === 'referral' && (
        <View style={styles.searchCard}>
          <View style={styles.iconCenter}>
            <WandSparkles size={28} color={colors.amber} />
          </View>
          <Text style={styles.cardTitle}>Referral assistant</Text>
          <Text style={styles.cardSubtitle}>
            Find warm intros and referral paths in your network
          </Text>
          <View style={styles.promptList}>
            {referralPrompts.map((prompt) => (
              <Pressable
                key={prompt}
                style={[
                  styles.promptPill,
                  submittedQuery === prompt && styles.promptPillActive
                ]}
                onPress={() => handlePromptTap(prompt)}
              >
                <Text
                  style={[
                    styles.promptText,
                    submittedQuery === prompt && styles.promptTextActive
                  ]}
                >
                  {prompt}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.inputRow}>
            <TextInput
              value={referralQuery}
              onChangeText={setReferralQuery}
              style={styles.searchInput}
              placeholder="Or type your own question..."
              placeholderTextColor={colors.textMuted}
              onSubmitEditing={handleSearch}
              returnKeyType="search"
            />
            <Pressable style={styles.searchButton} onPress={handleSearch}>
              {searching ? (
                <ActivityIndicator size="small" color={colors.black} />
              ) : (
                <Search size={18} color={colors.black} />
              )}
            </Pressable>
          </View>
        </View>
      )}

      {/* Loading */}
      {searching && (
        <View style={styles.loadingBlock}>
          <ActivityIndicator size="small" color={colors.amber} />
          <Text style={styles.loadingText}>Searching your network...</Text>
        </View>
      )}

      {!searching && notice && <Text style={styles.loadingText}>{notice}</Text>}

      {!searching && submittedQuery && answer ? (
        <View style={styles.answerCard} testID="ask-answer">
          <Text style={styles.sectionLabel}>Ghosty’s answer</Text>
          <Text style={styles.answerText}>{answer}</Text>
          {stats && (
            <Text style={styles.statsText}>
              Searched {stats.contacts} contact{stats.contacts === 1 ? '' : 's'} in {(stats.totalMs / 1000).toFixed(1)} s
            </Text>
          )}
        </View>
      ) : null}

      {/* Results */}
      {!searching && submittedQuery && results.length > 0 && (
        <View style={styles.resultsBlock}>
          <Text style={styles.sectionLabel}>Best Matches</Text>
          {results.map((result) => (
            <Pressable
              key={result.contact.id}
              style={styles.resultCard}
              onPress={() => onOpenContact(result.contact.id)}
              testID="ask-result"
            >
              <View style={styles.resultTop}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{result.contact.initials}</Text>
                </View>
                <View style={styles.resultIdentity}>
                  <Text style={styles.name}>{result.contact.name}</Text>
                  <Text style={styles.meta}>
                    {result.contact.role} · {result.contact.company}
                  </Text>
                </View>
                <Text style={styles.score}>{result.contact.valueScore.toFixed(1)}</Text>
              </View>
              <Text style={styles.reason}>{result.reason}</Text>
              <Text style={styles.ask}>{result.suggestedAsk}</Text>
              {result.matchedBy && (
                <Text style={styles.matchedBy}>
                  {result.matchedBy === 'both'
                    ? 'Matched by meaning and keywords'
                    : result.matchedBy === 'keywords'
                      ? 'Matched by keywords'
                      : 'Matched by meaning'}
                </Text>
              )}
            </Pressable>
          ))}
        </View>
      )}

      {/* No results */}
      {!searching && submittedQuery && results.length === 0 && (
        <View style={styles.emptyBlock}>
          <Text style={styles.emptyText}>No matches found. Try a different query.</Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background
  },
  content: {
    paddingHorizontal: 22,
    paddingTop: 56,
    paddingBottom: 124,
    gap: 18
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14
  },
  wandIcon: {
    width: 52,
    height: 52,
    borderRadius: 999,
    backgroundColor: colors.amber,
    alignItems: 'center',
    justifyContent: 'center'
  },
  headerText: {
    flex: 1
  },
  title: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '900'
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: 4
  },

  /* Tabs */
  tabRow: {
    flexDirection: 'row',
    gap: 0,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden'
  },
  tab: {
    flex: 1,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center'
  },
  tabActive: {
    backgroundColor: colors.amberSoft,
    borderBottomWidth: 2,
    borderBottomColor: colors.amber
  },
  tabText: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '800'
  },
  tabTextActive: {
    color: colors.amber
  },

  /* Search card */
  searchCard: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 20,
    gap: 14,
    alignItems: 'center'
  },
  iconCenter: {
    width: 56,
    height: 56,
    borderRadius: 999,
    backgroundColor: colors.amberSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4
  },
  cardTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '900',
    textAlign: 'center'
  },
  cardSubtitle: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%'
  },
  searchInput: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundSoft,
    color: colors.text,
    paddingHorizontal: 14,
    fontSize: 14
  },
  searchButton: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.amber,
    alignItems: 'center',
    justifyContent: 'center'
  },

  /* Referral prompts */
  promptList: {
    width: '100%',
    gap: 8
  },
  promptPill: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundSoft,
    paddingHorizontal: 14,
    paddingVertical: 12
  },
  promptPillActive: {
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft
  },
  promptText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700'
  },
  promptTextActive: {
    color: colors.amber
  },

  /* Loading */
  loadingBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 16
  },
  loadingText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700'
  },

  /* Results */
  resultsBlock: {
    gap: 12
  },
  sectionLabel: {
    color: colors.amber,
    fontSize: 11,
    fontWeight: '900',
    textTransform: 'uppercase'
  },
  resultCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 12
  },
  resultTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 999,
    backgroundColor: colors.amberSoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarText: {
    color: colors.amber,
    fontWeight: '900'
  },
  resultIdentity: {
    flex: 1,
    minWidth: 0
  },
  name: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900'
  },
  meta: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 3
  },
  score: {
    color: colors.amber,
    fontSize: 19,
    fontWeight: '900'
  },
  reason: {
    color: colors.text,
    fontSize: 13,
    lineHeight: 20
  },
  ask: {
    color: colors.teal,
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '800'
  },

  answerCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft,
    padding: 16,
    gap: 8
  },
  answerText: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '700'
  },
  statsText: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700'
  },
  matchedBy: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase'
  },

  /* Empty */
  emptyBlock: {
    paddingVertical: 24,
    alignItems: 'center'
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '700'
  }
});
