// API server entry

var express = require('express');
var path = require('path');
var fs = require('fs');
var logger = require('morgan');
var cookieParser = require('cookie-parser');
var { randomBytes } = require('node:crypto');
var ex_session = require('express-session');
var methodOverride = require('method-override');
var bcrypt = require('bcryptjs');

const admin = process.env.TRAFFIC_ADMIN_USERNAME;
const passwordHash = process.env.TRAFFIC_ADMIN_PASSWORD_HASH;
const sessionSecret = process.env.TRAFFIC_SESSION_SECRET;
const loginEnabled = Boolean(admin && passwordHash &&
  (process.env.NODE_ENV !== 'production' || sessionSecret?.length >= 32));

var routes = require('./routes/index');
var app = express();

var webDist = path.join(__dirname, '..', 'frontend', 'contacts', 'dist');
var webIndex = path.join(webDist, 'index.html');
var trafficDist = path.join(__dirname, '..', 'frontend', 'traffic', 'dist');

app.use(logger('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(methodOverride());
app.use(cookieParser());
app.use(ex_session({
  secret: sessionSecret || randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  cookie: { sameSite: 'lax', httpOnly: true, secure: 'auto' }
}));

var passport = require('passport');
var LocalStrategy = require('passport-local').Strategy;
app.use(passport.initialize());
app.use(passport.session());

passport.use(new LocalStrategy(
  {
    usernameField: 'username',
    passwordField: 'password'
  },
  function (user, pswd, done) {
    if (!loginEnabled || user !== admin) return done(null, false);
    bcrypt.compare(pswd, passwordHash, function (err, matches) {
      done(err, matches ? admin : false);
    });
  }
));

passport.serializeUser(function (username, done) {
  done(null, username);
});

passport.deserializeUser(function (username, done) {
  done(null, loginEnabled && username === admin ? admin : false);
});

app.use('/', routes);

var trafficApiRoute = require('./routes/traffic-api');
app.use('/api', trafficApiRoute);

app.use('/traffic', express.static(trafficDist));
app.get('/traffic/*', function (req, res) {
  res.sendFile(path.join(trafficDist, 'index.html'));
});

if (process.env.NODE_ENV === 'production' || fs.existsSync(webIndex)) {
  app.use(express.static(webDist));
  app.get('*', function (req, res, next) {
    if (req.path.startsWith('/api') || req.path.startsWith('/traffic')) {
      return next();
    }
    res.sendFile(webIndex);
  });
}

app.use(function (req, res, next) {
  var err = new Error('Not Found');
  err.status = 404;
  next(err);
});

app.use(function (err, req, res, next) {
  if (res.headersSent) return next(err);
  const status = err.status || 500;
  const message = status >= 500 ? 'Internal server error' : err.message;
  if (req.path.startsWith('/api/')) return res.status(status).json({ message });
  return res.status(status).type('text/plain').send(message);
});

module.exports = app;

var debug = require('debug')('guess:server');
var http = require('http');

var port = normalizePort(process.env.PORT || '3000');
app.set('port', port);

var server = http.createServer(app);
var hostname = '127.0.0.1';

async function start() {
  server.on('error', onError);
  server.on('listening', onListening);
  if (process.env.TRAFFIC_API_SOCKET) {
    server.listen(process.env.TRAFFIC_API_SOCKET);
  } else {
    await routes.dbReady;
    server.listen(port, hostname);
  }
}

if (require.main === module) start();

function normalizePort(val) {
  var port = parseInt(val, 10);
  if (isNaN(port)) {
    return val;
  }
  if (port >= 0) {
    return port;
  }
  return false;
}

function onError(error) {
  if (error.syscall !== 'listen') {
    throw error;
  }
  var bind = typeof port === 'string'
    ? 'Pipe ' + port
    : 'Port ' + port;
  switch (error.code) {
    case 'EACCES':
      console.error(bind + ' requires elevated privileges');
      process.exit(1);
      break;
    case 'EADDRINUSE':
      console.error(bind + ' is already in use');
      process.exit(1);
      break;
    default:
      throw error;
  }
}

function onListening() {
  var addr = server.address();
  var bind = typeof addr === 'string'
    ? 'pipe ' + addr
    : 'port ' + addr.port;
  debug('Listening on ' + bind);
}
