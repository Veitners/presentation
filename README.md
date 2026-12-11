# Department Chat

Scan one QR code, enter your name, pick your department, and chat. Each room also has an
Ideas panel where people add ideas and vote on them.

## Run

```bash
npm install
npm start
```

- App: `http://localhost:3000/`
- QR poster: `/poster.html`
- Voting results per department: `/results.html`

Set `PUBLIC_URL` to your public address so the QR code points to it, e.g.
`PUBLIC_URL=https://chat.example.com npm start`. `PORT` changes the port.

## Notes

- Chat history, ideas and votes are kept in memory and are cleared on restart.
- Run a single instance only. There are no logins, and the results page is open to anyone with the link.
- Edit the department list at the top of `server.js`.
