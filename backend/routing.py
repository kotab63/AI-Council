"""Explicit membership and deterministic, no-extra-call moderator selection."""
from collections import defaultdict, Counter
from .config import COUNCIL_MODELS, CHAIRMAN_MODEL
from .recovery import checkpoint_scope
CLAUDE = 'anthropic/claude-fable-5.2'
GEMINI = 'google/gemini-4-carbon'

def selected_models(choice):
    if choice not in ('all', 'without_claude'):
        raise ValueError('Unknown membership option.')
    return [m for m in COUNCIL_MODELS if choice == 'all' or m != CLAUDE]

def active_members():
    return selected_models((checkpoint_scope.get() or {}).get('members', 'all'))

def validate_chair(choice, members):
    if choice != 'auto' and choice not in members:
        raise ValueError('Chairman must be an active Council member.')

def preferred(members):
    return CHAIRMAN_MODEL if CHAIRMAN_MODEL in members else members[0]

def call_count(mode, n, expanded=True):
    rounds = {'quick':1, 'standard':2, 'deep':3, 'maximum':5, 'adaptive':5 if expanded else 3}
    return rounds[mode]*n+1

def chat_chair(stage1, stage2):
    members = active_members()
    choice = (checkpoint_scope.get() or {}).get('chairman', CHAIRMAN_MODEL)
    validate_chair(choice, members)
    if choice != 'auto': return choice, 'Manually selected'
    labels = {f'Response {chr(65+i)}': item['model'] for i,item in enumerate(stage1)}
    scores = defaultdict(list)
    seen=set()
    for review in stage2:
        reviewer = review.get('model'); ranks = review.get('parsed_ranking') or []
        if reviewer not in members or reviewer in seen or len(ranks)!=len(labels) or set(ranks)!=set(labels): continue
        seen.add(reviewer)
        others=[labels[label] for label in ranks if labels[label]!=reviewer]
        for pos, model in enumerate(others): scores[model].append(pos)
    # Require every member to provide a valid ranking, avoiding unequal vote coverage.
    if len(seen)!=len(members) or any(len(scores[m])!=len(members)-1 for m in members):
        return preferred(members), 'Auto: no complete comparable peer rankings; default moderator'
    best=min(sum(scores[m])/len(scores[m]) for m in members)
    tied=[m for m in members if sum(scores[m])/len(scores[m])==best]
    return preferred(tied), 'Auto: highest peer ranking, excluding self-rank; ties use configured preference'

def studio_chair(job, reviews):
    members=job['members']; choice=job.get('chairman', GEMINI)
    validate_chair(choice,members)
    if choice!='auto': return choice, 'Manually selected / legacy default'
    if job['kind']=='audio': return GEMINI, 'Auto: direct audio analyst moderates'
    votes=Counter()
    for reviewer, review in zip(members,reviews):
        lines=[line.strip() for line in review['text'].splitlines() if line.strip().startswith('CHAIRMAN_VOTE:')]
        if len(lines)!=1: continue
        vote=lines[0].split(':',1)[1].strip()
        if vote in members and vote!=reviewer: votes[vote]+=1
    if sum(votes.values())!=len(members): return preferred(members), 'Auto: incomplete peer votes; default moderator'
    best=max(votes.values()); tied=[m for m in members if votes[m]==best]
    return preferred(tied), 'Auto: peer moderator votes; ties use configured preference'
