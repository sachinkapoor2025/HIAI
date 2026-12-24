# Trust Boundaries

```text
[ Browser / Human ]
        |  TLS + Cognito MFA
        v
[ Amplify: Human Interface ] ---- human JWT ----> [ Human API Lambda ]
                                                        |
                                                        v
                                              [ DynamoDB task/approval ]
                                                        |
[ AI Runtime Lambda ] -- agent identity --> [ Governance PDP/PEP ]
        ^                                           |
        | result only                               v
        +------------------------------- [ Execution Broker ]
                                                    |
                                                    v
                                          [ Secrets Manager / KMS ]
                                                    |
                                                    v
                                          [ Approved resource ]

Kill switch path:
[ Human ] -> [ Kill Switch Lambda ] -> [ DynamoDB kill flag ]
                                         ^
                                         |
                          every Governance request reads this first
```

## Forbidden edges

- AI Runtime -> Secrets Manager
- AI Runtime -> Human API admin routes
- AI Runtime -> Amplify / Human UI
- Human Interface -> AI Runtime
- External document -> Policy store
- AI Runtime -> Kill switch clear
