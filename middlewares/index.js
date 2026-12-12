export function notFound(req, res, next) {
   res.status(404);
   next(new Error(`Not Found - ${req.originalUrl}`));
}

// Express identifies error handlers by their four-argument signature.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
   const statusCode = err.status ?? err.statusCode ?? (res.statusCode >= 400 ? res.statusCode : 500);
   const exposeDetails = req.app.locals.config?.exposeErrors;

   if (statusCode >= 500) console.error(err);

   res.status(statusCode).json({
      success: false,
      msg: statusCode >= 500 && !exposeDetails ? 'Something went wrong' : err.message,
      ...(exposeDetails && { stack: err.stack })
   });
}
