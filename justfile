# Deploy the Kingdombot Fly app with a rolling HA release across its 3 Machines.
# At most one Machine is replaced at a time (max_unavailable = 1), so the HTTP
# interactions endpoint stays available and the Upstash Redis leader lease
# hands the single Discord gateway session to a surviving/new Machine.
deploy:
    cd bot && fly deploy --remote-only --strategy rolling --max-unavailable 1 --yes --env BETTERSTACK_RELEASE=kingdombot@$(git rev-parse HEAD)
