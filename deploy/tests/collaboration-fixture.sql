INSERT INTO "User" (id,email,name,"supabaseId","updatedAt") VALUES
    ('owner','owner@example.invalid','Owner','owner',now()),
    ('editor','editor@example.invalid','Editor','editor',now()),
    ('viewer','viewer@example.invalid','Viewer','viewer',now()),
    ('unrelated','unrelated@example.invalid','Unrelated','unrelated',now());
INSERT INTO "Diagram" (id,title,"userId","updatedAt",elements,connections) VALUES
    ('legacy','Legacy fulfilment workflow','owner',now(),
     '[{"id":"legacy-rect","type":"rectangle","x":120,"y":180,"width":160,"height":80,"text":"Review order"}]','null'::jsonb);
INSERT INTO "Collaboration" ("userId","diagramId","accessLevel") VALUES
    ('viewer','legacy','VIEW'), ('editor','legacy','EDIT');
